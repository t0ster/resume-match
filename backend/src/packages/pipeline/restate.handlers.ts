/**
 * Implements the pipeline's Restate contracts; {@link PipelineRestateHandlers} registers them with
 * the Restate endpoint. Step services run one durable step per invocation, so a step's retries
 * never interrupt another.
 */
import { TerminalError } from "@restatedev/restate-sdk";
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Result, Schema } from "effect";

import { isRetryableModelError, modelErrorSchema } from "#lib/llm/errors";
import * as Semaphore from "#lib/semaphore";
import { jobClassifierIdSchema } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import { MatchingCore } from "#packages/matching-core/service";
import { JobFetching } from "#packages/postings/restate";
import type { StoredPosting, SubmittedPosting } from "#packages/postings/schema";
import { Postings } from "#packages/postings/service";
import {
  type ProfileId,
  profileIdSchema,
  type ResumeVersionId,
  resumeVersionIdSchema,
  matchingScopeSchema,
  matchesJob,
} from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";
import { StructuredJob } from "#packages/structured-job/service";
import { StructuredResume as StructuredResumeService } from "#packages/structured-resume/service";

import { gatewaySemaphore } from "./lib/gateway-permit";

export { gatewaySemaphore };
import {
  identifyPages,
  indexPageFailureMessages,
  jobPageFailureMessages,
  remoteFailureMessage,
} from "./lib/imports";
import { classifyJob, structureJob } from "./lib/job-analysis";
import {
  assessCriterionsStep,
  classifyMatchStep,
  fillMatch,
  requestFillMatches,
} from "./lib/match";
import { importStoppedMessage, type PageAttempt, PipelineStore } from "./lib/store";
import {
  JobAnalysis,
  JobAnalysisBackfill,
  Imports,
  JobMatching,
  JobAnalysisSteps,
  MatchingTriggers,
  matchPairSchema,
  PairMatching,
  pageAttemptSchema,
  queuedPageSchema,
  ResumeAnalysis,
  type StructureJobError,
  structureJobError,
} from "./restate";
import { type ImportId, type JobAnalysis as StoredJobAnalysis, jobAnalysisSchema } from "./schema";
import { JobAnalysisChangedListener, JobExclusions, JobImportedListener } from "./service";

const jobFetching = Restate.Client.orDie(Restate.client(JobFetching));
const imports = Restate.Client.orDie(Restate.client(Imports));
const matchingTriggers = Restate.client(MatchingTriggers);

const jobAnalysisSteps = Restate.client(JobAnalysisSteps);
const jobAnalysis = Restate.client(JobAnalysis);

/** Whether a stored analysis has its structured job and every job classifier result. */
const isComplete = (analysis: StoredJobAnalysis | undefined) =>
  analysis?.structured != null &&
  jobClassifierIdSchema.literals.every((classifier) => analysis.classifiers[classifier]);

/** The `JobAnalysis` key: the job ID; a key that is not one is a defect. */
const currentJobId = Restate.key.pipe(
  Effect.flatMap(Schema.decodeEffect(jobIdSchema)),
  Effect.orDie,
);

/**
 * Steps get three attempts, the first retry after two seconds, then a defect fails the invocation
 * at once, so callers die or get an error instead of waiting, and `Restate.onError` cleanup runs.
 */
const handlerOptions = {
  onDefect: "fail",
  runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
} as const;

/**
 * As {@link handlerOptions}, plus an invocation retry policy of three attempts, the first retry
 * after two seconds, so attempts Restate aborts (a call busy past about 11 minutes) are bounded
 * too; after them the invocation pauses: visible in Restate, its caller waits until it is resumed
 * or cancelled. For handlers whose failure must stay their own (`PairMatching`) and for holders of
 * a gateway permit (`structureJob`, `assessCriterions`), whose hold this bounds within the lease.
 */
const isolatedHandlerOptions = {
  ...handlerOptions,
  retryPolicy: { maxAttempts: 3, initialInterval: "2 seconds" },
} as const;

/**
 * `classifyJob` and backfill: no `runRetry` and no step `retry`, so a failed `Restate.run`
 * attempt never gives up and journals no terminal completion: a defect (database, network) fails
 * the attempt, Restate retries the invocation with backoff, then pauses it (default `onDefect`);
 * resuming re-runs the step, and the awaiting `JobAnalysis` call continues once the child ends.
 */
const analysisHandlerOptions = {
  retryPolicy: {
    maxAttempts: 10,
    initialInterval: "2 seconds",
    maxInterval: "1 minute",
    exponentiationFactor: 2,
  },
} as const;

/** Attempts of a step that fails with a retryable declared (model) failure. */
const declaredAttempts = 3;

/**
 * Runs `action` as journaled steps, re-running it after a retryable declared failure up to
 * {@link declaredAttempts} times with a durable backoff; the attempt count comes from the
 * journaled results, so replays never reset it. The last declared failure is the result.
 * Defects are not handled here: the handler's `runRetry` and `onDefect` decide.
 */
const runWithDeclaredRetries = <
  S extends Schema.Codec<any, any>,
  E extends Schema.Codec<any, any>,
  R,
>(
  name: string,
  action: Effect.Effect<S["Type"], E["Type"], R>,
  options: { readonly success: S; readonly error: E },
  isRetryable: (error: E["Type"]) => boolean,
) =>
  Effect.gen(function* () {
    for (let attempt = 1; ; attempt++) {
      const step = Restate.run(
        attempt === 1 ? name : `${name}-attempt-${attempt}`,
        action as never,
        options,
      ) as Restate.Durable<S["Type"], E["Type"], R | Restate.Invocation>;
      const result = yield* Restate.result(step);
      if (Result.isSuccess(result)) return result.success;
      if (attempt >= declaredAttempts || !isRetryable(result.failure)) {
        return yield* Effect.fail(result.failure);
      }
      yield* Restate.sleep(`${2 ** attempt} seconds`);
    }
  });

/** Jobs read per journaled step by `analyzeMissing`. */
const backfillBatchSize = 100;

/** Whether another structuring attempt may succeed: a fresh extraction may quote correctly. */
const isRetryableStructureJobError = (error: StructureJobError) =>
  error._tag === "StructuredJobEvidenceNotFound" || isRetryableModelError(error);

/**
 * After an analysis write step (or one that skipped its write): reads the job's persisted analysis
 * in a separate journaled step, then sends it to the listener outside the step, so the send is
 * journaled once.
 */
const notifyJobAnalysisChanged = (jobId: JobId) =>
  Effect.gen(function* () {
    const store = yield* PipelineStore.Service;
    const analysis = yield* Restate.run(
      "read-job-analysis-snapshot",
      Effect.flatMap(store.getJobAnalysis(jobId), (analysis) =>
        analysis
          ? Effect.succeed(analysis)
          : Effect.die(new Error(`Job ${jobId} has no stored analysis`)),
      ),
      { success: jobAnalysisSchema, error: Schema.Never },
    );
    const { structured, ...change } = analysis;
    yield* (yield* JobAnalysisChangedListener).jobAnalysisChanged(change);
    return structured !== null;
  });

const jobAnalysisStepsHandlers = JobAnalysisSteps.toLayer(
  {
    structureJob: (jobId) =>
      Restate.run("structure-job", structureJob(jobId), {
        success: Schema.Void,
        error: structureJobError,
        retry: { while: isRetryableStructureJobError },
      }).pipe(Semaphore.withPermit(gatewaySemaphore)),
    classifyJob: ({ jobId, classifier }) =>
      runWithDeclaredRetries(
        `classify-${classifier}`,
        classifyJob(jobId, classifier),
        { success: Schema.Void, error: modelErrorSchema },
        isRetryableModelError,
      ).pipe(Effect.andThen(notifyJobAnalysisChanged(jobId)), Effect.asVoid),
  },
  {
    ...analysisHandlerOptions,
    // Holds a gateway permit: a defect fails it instead of pausing (`JobAnalysis` tolerates that;
    // the structured job stays absent until the next analysis); three aborted attempts pause it.
    handlers: { structureJob: isolatedHandlerOptions },
  },
);

const jobAnalysisHandlers = JobAnalysis.toLayer(
  {
    analyze: () =>
      Effect.gen(function* () {
        const jobId = yield* currentJobId;
        const store = yield* PipelineStore.Service;
        const stored = yield* Restate.run("read-job-analysis", store.getJobAnalysis(jobId), {
          success: Schema.UndefinedOr(jobAnalysisSchema),
          error: Schema.Never,
        });
        // Independent calls: structuring and each classifier never wait for or fail each other.
        // `structureJob` fails with a remote defect after its step retries: its result stays
        // absent, as after a declared failure. Replays see the same journaled failure.
        const succeeded = (call: Restate.Fiber<Result.Result<void, unknown>, never>) =>
          Restate.join(call).pipe(
            Restate.map(Result.isSuccess),
            Effect.catchDefect((defect) =>
              Effect.as(
                Effect.logWarning("Job analysis step failed with a defect", { jobId, defect }),
                false,
              ),
            ),
          );
        const structuring = stored?.structured
          ? undefined
          : yield* Restate.fork(Restate.result(jobAnalysisSteps.structureJob(jobId)));
        const classifying = yield* Effect.forEach(
          jobClassifierIdSchema.literals.filter((classifier) => !stored?.classifiers[classifier]),
          (classifier) =>
            Restate.fork(Restate.result(jobAnalysisSteps.classifyJob({ jobId, classifier }))),
        );
        // Right after the structured job is stored: notify, and match the job with its importers'
        // resumes. Here rather than in `structureJob`, so a failure here retries rather than being
        // tolerated as a failed step.
        if (structuring && (yield* succeeded(structuring))) {
          if (yield* notifyJobAnalysisChanged(jobId)) {
            yield* matchingTriggers.matchJob({ jobId, afterProfileId: null }, { discard: true });
          }
        }
        for (const fiber of classifying) yield* succeeded(fiber);
      }),
  },
  /*
   * A dropped request would leave the job unanalyzed until the next import or backfill, so never fail
   * for good: retry without an attempt limit, backing off to one minute; a persistent defect
   * retries, then pauses. Failed analysis steps, declared or defects, are expected failures here:
   * their results stay absent.
   */
  {
    runRetry: { initialInterval: "1 second", maxInterval: "1 minute", exponentiationFactor: 2 },
    retryPolicy: { initialInterval: "1 second", maxInterval: "1 minute", exponentiationFactor: 2 },
  },
);

const jobAnalysisBackfillHandlers = JobAnalysisBackfill.toLayer(
  {
    analyzeMissing: ({ limit, afterJobId, dryRun }) =>
      Effect.gen(function* () {
        const postings = yield* Postings.Service;
        const store = yield* PipelineStore.Service;
        let after: JobId | null = afterJobId ?? null;
        const missing: Array<{ jobId: JobId; structured: boolean; classifiers: number }> = [];
        for (let batch = 0; missing.length < limit; batch++) {
          const jobIds: ReadonlyArray<JobId> = yield* Restate.run(
            `read-job-ids-${batch}`,
            postings.listJobIds(after, backfillBatchSize),
            { success: Schema.Array(jobIdSchema), error: Schema.Never },
          );
          const incomplete = yield* Restate.run(
            `find-incomplete-${batch}`,
            Effect.map(store.findJobAnalyses(jobIds), (analyses) => {
              const byJob = new Map(analyses.map((analysis) => [analysis.jobId, analysis]));
              return jobIds.flatMap((jobId) => {
                const analysis = byJob.get(jobId);
                if (isComplete(analysis)) return [];
                const classifiers = jobClassifierIdSchema.literals.filter(
                  (classifier) => !analysis?.classifiers[classifier],
                ).length;
                return [{ jobId, structured: analysis?.structured == null, classifiers }];
              });
            }),
            {
              success: Schema.Array(
                Schema.Struct({
                  jobId: jobIdSchema,
                  structured: Schema.Boolean,
                  classifiers: Schema.Number,
                }),
              ),
              error: Schema.Never,
            },
          );
          missing.push(...incomplete.slice(0, limit - missing.length));
          const last = jobIds.at(-1);
          if (missing.length >= limit) {
            after = missing.at(-1)!.jobId;
            break;
          }
          if (!last || jobIds.length < backfillBatchSize) {
            after = null;
            break;
          }
          after = last;
        }
        if (!dryRun) {
          for (const { jobId } of missing) {
            yield* jobAnalysis.key(jobId).analyze(undefined, { discard: true });
          }
        }
        return {
          jobs: missing.length,
          missingStructured: missing.filter((job) => job.structured).length,
          missingClassifierResults: missing.reduce((sum, job) => sum + job.classifiers, 0),
          next: after,
        };
      }),
  },
  analysisHandlerOptions,
);

/** A resume version and its owner. */
const versionOwnerSchema = Schema.Struct({
  profileId: profileIdSchema,
  resumeVersionId: resumeVersionIdSchema,
  matchingScope: matchingScopeSchema,
});

/** The versions whose analysis is ready; matching starts only for them. */
const analyzedVersions = Effect.fnUntraced(function* (
  versions: ReadonlyArray<typeof versionOwnerSchema.Type>,
) {
  const analyses = yield* (yield* PipelineStore.Service).findResumeAnalyses(
    versions.map(({ resumeVersionId }) => resumeVersionId),
  );
  const ready = new Set<string>(
    analyses
      .filter(({ status }) => status === "ready")
      .map(({ resumeVersionId }) => resumeVersionId),
  );
  return versions.filter(({ resumeVersionId }) => ready.has(resumeVersionId));
});

/**
 * Records that the profile imported the posting and settles its job page done, in one step; when
 * the page is no longer queued at its attempt (stopped, or retried since), does nothing more.
 * Then publishes `JobImported`, starts the job's analysis (it computes only absent results, so a
 * known job's incomplete analysis is retried) and, once the job has its structured job, starts matching it
 * against the user's analyzed resumes, unless the user's matching excludes it (`JobExclusions`,
 * e.g. a re-import of a trashed job). A job analyzed later is matched by `MatchingTriggers.matchJob`;
 * a resume analyzed later by `MatchingTriggers.matchResumeVersion`.
 */
const importJob = Effect.fn("importJob")(function* (
  importId: ImportId,
  page: PageAttempt,
  profileId: ProfileId,
  stored: StoredPosting,
) {
  const store = yield* PipelineStore.Service;
  const profile = yield* Profile.Service;
  const { jobId } = stored;
  const { settled, structured } = yield* Restate.run(
    "record-import",
    Effect.gen(function* () {
      // Read back after the write: a re-run sees the stored outcome, never its own insert's.
      const isNew = yield* store.settleJobPage(importId, page, profileId);
      const analysis = yield* store.getJobAnalysis(jobId);
      return { settled: isNew !== undefined, structured: analysis?.structured != null };
    }),
    {
      success: Schema.Struct({ settled: Schema.Boolean, structured: Schema.Boolean }),
      error: Schema.Never,
    },
  );
  if (!settled) return;
  const { markdown: _, ...posting } = stored.posting;
  yield* (yield* JobImportedListener).jobImported({
    profileId,
    jobId,
    revision: stored.revision,
    posting,
  });
  yield* jobAnalysis.key(jobId).analyze(undefined, { discard: true });
  if (!structured) return;
  const versions = yield* Restate.run(
    "list-analyzed-resumes",
    Effect.gen(function* () {
      const excluded = yield* (yield* JobExclusions).excludedJobIds(profileId, [jobId]);
      if (excluded.length > 0) return [];
      return yield* analyzedVersions(yield* profile.listProfilesReadyResumeVersionIds([profileId]));
    }),
    { success: Schema.Array(versionOwnerSchema), error: Schema.Never },
  );
  yield* requestFillMatches(
    versions
      .filter((version) => matchesJob(version.matchingScope, jobId))
      .map(({ profileId, resumeVersionId }) => ({ profileId, resumeVersionId, jobId })),
  );
});

const jobMatchingHandlers = JobMatching.toLayer(
  { assessCriterions: assessCriterionsStep, classifyMatch: classifyMatchStep },
  // `assessCriterions` holds a gateway permit: bounded attempts.
  { ...handlerOptions, handlers: { assessCriterions: isolatedHandlerOptions } },
);

/** Sends a visit per page; the idempotency key runs each page's attempt once, however often sent. */
const sendVisits = (importId: ImportId, pages: ReadonlyArray<PageAttempt>) =>
  Effect.forEach(
    pages,
    ({ pageKey, attempt }) =>
      imports.visitPage(
        { importId, pageKey, attempt },
        { discard: true, idempotencyKey: `${importId}:${pageKey}:${attempt}` },
      ),
    { discard: true },
  );

/**
 * A postings call's result, or undefined when postings failed it for good with an undeclared
 * failure (a defect there): that failure is journaled, so retrying would only replay it. Any
 * other defect still dies, so the visit retries, then pauses.
 */
const remoteResult = <A, E, R>(call: Effect.Effect<A, E, R>) =>
  call.pipe(
    Effect.catchDefect((defect) =>
      defect instanceof TerminalError ? Effect.succeed(undefined) : Effect.die(defect),
    ),
  );

/**
 * Visits a queued page at its attempt: imports a job page's job (a submitted posting's, stored from
 * `posting`), or reads an index page's links.
 */
const visitPage = Effect.fn("visitPage")(function* (
  importId: ImportId,
  page: PageAttempt,
  store: PipelineStore.Interface,
  posting?: SubmittedPosting,
) {
  const queued = yield* Restate.run(
    "read-page",
    Effect.map(store.findQueuedPage(importId, page), (found) => found ?? null),
    {
      success: Schema.NullOr(queuedPageSchema),
      error: Schema.Never,
    },
  );
  if (!queued) return;
  const fail = (error: string) =>
    Restate.run("fail-page", store.failPage(importId, page, error), {
      success: Schema.Void,
      error: Schema.Never,
    });
  if (queued.kind !== "index") {
    if (queued.kind === "posting" && !posting) {
      return yield* Effect.die(new Error(`Submitted posting ${page.pageKey} visited without it`));
    }
    const found = yield* remoteResult(
      Restate.result(
        posting
          ? jobFetching.storeSubmittedPosting(posting)
          : jobFetching.findOrFetchJob(queued.url),
      ),
    );
    if (found === undefined) return yield* fail(remoteFailureMessage);
    if (Result.isFailure(found)) return yield* fail(jobPageFailureMessages[found.failure._tag]);
    if (found.success.jobId !== page.pageKey) {
      return yield* Effect.die(new Error(`Found job ${found.success.jobId}, not ${page.pageKey}`));
    }
    return yield* importJob(importId, page, queued.profileId, found.success);
  }
  const read = yield* remoteResult(Restate.result(jobFetching.readIndexPage(queued.url)));
  if (read === undefined) return yield* fail(remoteFailureMessage);
  if (Result.isFailure(read)) return yield* fail(indexPageFailureMessages[read.failure._tag]);
  const children = yield* Restate.run(
    "add-links",
    Effect.gen(function* () {
      // Links of unsupported pages are skipped.
      const { pages } = yield* identifyPages(read.success.links);
      yield* store.settleIndexPage(importId, page, pages);
      // Read back after the write: a re-run sends the same visits.
      return yield* store.listQueuedPages(importId, page.pageKey);
    }),
    { success: Schema.Array(pageAttemptSchema), error: Schema.Never },
  );
  yield* sendVisits(importId, children);
});

const importsHandlers = Imports.toLayer(
  {
    start: ({ userId, importId, seeds }) =>
      Effect.gen(function* () {
        const store = yield* PipelineStore.Service;
        const profile = yield* Profile.Service;
        const queued = yield* Restate.run(
          "create-import",
          Effect.gen(function* () {
            const profileId = yield* profile.ensureProfileId(userId);
            yield* store.createImport(importId, profileId, seeds);
            // Read back after the write: a re-run sends the same visits. Another profile's
            // import with this ID gets none.
            if ((yield* store.findImportOwner(importId)) !== profileId) return [];
            return yield* store.listQueuedPages(importId, null);
          }),
          { success: Schema.Array(pageAttemptSchema), error: Schema.Never },
        );
        yield* sendVisits(importId, queued);
      }),
    retry: (importId) =>
      Effect.gen(function* () {
        const store = yield* PipelineStore.Service;
        const failed = yield* Restate.run("list-failed-pages", store.listFailedPages(importId), {
          success: Schema.Array(pageAttemptSchema),
          error: Schema.Never,
        });
        // Guarded by each page's failed attempt, so a re-run or a concurrent retry requeues nothing twice.
        yield* Restate.run("requeue-pages", store.requeuePages(importId, failed), {
          success: Schema.Void,
          error: Schema.Never,
        });
        yield* sendVisits(
          importId,
          failed.map(({ pageKey, attempt }) => ({ pageKey, attempt: attempt + 1 })),
        );
      }),
    startPostings: ({ userId, importId, postings }) =>
      Effect.gen(function* () {
        const store = yield* PipelineStore.Service;
        const profile = yield* Profile.Service;
        const queued = yield* Restate.run(
          "create-import",
          Effect.gen(function* () {
            const profileId = yield* profile.ensureProfileId(userId);
            yield* store.createImport(
              importId,
              profileId,
              postings.map(({ key, posting }) => ({
                key,
                url: posting.metadata.url,
                kind: "posting" as const,
              })),
            );
            // Read back after the write: a re-run sends the same imports. Another profile's
            // import with this ID gets none.
            if ((yield* store.findImportOwner(importId)) !== profileId) return [];
            return yield* store.listQueuedPages(importId, null);
          }),
          { success: Schema.Array(pageAttemptSchema), error: Schema.Never },
        );
        const byKey = new Map(postings.map(({ key, posting }) => [key as string, posting]));
        yield* Effect.forEach(
          queued,
          ({ pageKey, attempt }) => {
            const posting = byKey.get(pageKey);
            if (!posting) return Effect.die(new Error(`No submitted posting for ${pageKey}`));
            return imports.importPosting(
              { importId, pageKey, attempt, posting },
              { discard: true, idempotencyKey: `${importId}:${pageKey}:${attempt}` },
            );
          },
          { discard: true },
        );
      }),
    importPosting: ({ importId, posting, ...page }) =>
      Effect.flatMap(PipelineStore.Service, (store) =>
        visitPage(importId, page, store, posting).pipe(
          Restate.onError(() =>
            Restate.run("stop-page", store.failPage(importId, page, importStoppedMessage), {
              success: Schema.Void,
              error: Schema.Never,
            }).pipe(Effect.orDie),
          ),
        ),
      ),
    visitPage: ({ importId, ...page }) =>
      Effect.flatMap(PipelineStore.Service, (store) =>
        visitPage(importId, page, store).pipe(
          // On cancellation: fails the page only while it is still queued at this attempt.
          Restate.onError(() =>
            Restate.run("stop-page", store.failPage(importId, page, importStoppedMessage), {
              success: Schema.Void,
              error: Schema.Never,
            }).pipe(Effect.orDie),
          ),
        ),
      ),
  },
  // Restate's default for all three: a defect (e.g. the database down after a settle committed)
  // retries the invocation, then pauses it, so a resumed one still sends the visits, `JobImported`,
  // analysis and matching its committed settle owes. A paused visit's page stays queued until it
  // is resumed, or until Stop fails it; a resumed visit then finds it not queued and settles
  // nothing. Fetch failures are bounded by postings and settle the page failed.
);

const pairMatchingHandlers = PairMatching.toLayer(
  {
    // A defect fails only this pair.
    matchMissing: fillMatch,
  },
  isolatedHandlerOptions,
);

/** Importers handled per `matchJob` invocation. */
const matchJobBatchSize = 200;

/** Imported jobs handled per `matchResumeVersion` invocation. */
const matchResumeVersionBatchSize = 200;

/** Retries without an attempt limit, backing off to one minute. */
const unlimitedRetryPolicy = {
  initialInterval: "1 second",
  maxInterval: "1 minute",
  exponentiationFactor: 2,
} as const;

const matchingTriggersHandlers = MatchingTriggers.toLayer(
  {
    matchResumeVersion: ({ resumeVersionId, afterJobId }) =>
      Effect.gen(function* () {
        const store = yield* PipelineStore.Service;
        const batch = yield* Restate.run(
          "list-unmatched-jobs",
          Effect.gen(function* () {
            const [analysis] = yield* store.findResumeAnalyses([resumeVersionId]);
            if (analysis?.status !== "ready") return { profileId: null, jobIds: [], next: null };
            const version = yield* (yield* Profile.Service).getResumeVersion(resumeVersionId);
            if (version?.textStatus !== "ready" || version.profileId !== analysis.profileId)
              return { profileId: null, jobIds: [], next: null };
            const jobIds = yield* store.listImportedStructuredJobIds(
              analysis.profileId,
              afterJobId,
              matchResumeVersionBatchSize,
              version.matchingScope.kind === "job" ? version.matchingScope.jobId : null,
            );
            const excluded = new Set<string>(
              yield* (yield* JobExclusions).excludedJobIds(analysis.profileId, jobIds),
            );
            // Every pair: matchMissing skips complete ones and retries failed or incomplete ones.
            return {
              profileId: analysis.profileId,
              jobIds: jobIds.filter((jobId) => !excluded.has(jobId)),
              // Pages by the unfiltered page, so excluded jobs never end the chain early.
              next: jobIds.length < matchResumeVersionBatchSize ? null : (jobIds.at(-1) ?? null),
            };
          }),
          {
            success: Schema.Struct({
              profileId: Schema.NullOr(profileIdSchema),
              jobIds: Schema.Array(jobIdSchema),
              next: Schema.NullOr(jobIdSchema),
            }),
            error: Schema.Never,
          },
        );
        const { profileId } = batch;
        if (profileId === null) return;
        yield* requestFillMatches(
          batch.jobIds.map((jobId) => ({ resumeVersionId, jobId, profileId })),
        );
        if (batch.next !== null) {
          yield* matchingTriggers.matchResumeVersion(
            { resumeVersionId, afterJobId: batch.next },
            { discard: true },
          );
        }
      }),
    matchJob: ({ jobId, afterProfileId }) =>
      Effect.gen(function* () {
        const store = yield* PipelineStore.Service;
        const profile = yield* Profile.Service;
        const batch = yield* Restate.run(
          "list-unmatched-resumes",
          Effect.gen(function* () {
            // The page bounds importers per invocation, not pairs: one may have several ready versions.
            const profileIds = yield* store.listImporters(jobId, afterProfileId, matchJobBatchSize);
            const excluded = new Set<string>(
              yield* (yield* JobExclusions).excludedProfileIds(jobId, profileIds),
            );
            const versions = (yield* analyzedVersions(
              yield* profile.listProfilesReadyResumeVersionIds(
                profileIds.filter((profileId) => !excluded.has(profileId)),
              ),
            )).filter((version) => matchesJob(version.matchingScope, jobId));
            const matched = new Set<string>(
              yield* store.findMatchedVersionIds(
                versions.map(({ resumeVersionId }) => resumeVersionId),
                jobId,
              ),
            );
            return {
              pairs: versions
                .filter(({ resumeVersionId }) => !matched.has(resumeVersionId))
                .map(({ profileId, resumeVersionId }) => ({ profileId, resumeVersionId })),
              // Pages by the unfiltered page, so excluded importers never end the chain early.
              next: profileIds.length < matchJobBatchSize ? null : (profileIds.at(-1) ?? null),
            };
          }),
          {
            success: Schema.Struct({
              pairs: Schema.Array(
                Schema.Struct({
                  profileId: profileIdSchema,
                  resumeVersionId: resumeVersionIdSchema,
                }),
              ),
              next: Schema.NullOr(profileIdSchema),
            }),
            error: Schema.Never,
          },
        );
        yield* requestFillMatches(batch.pairs.map((pair) => ({ ...pair, jobId })));
        if (batch.next !== null) {
          yield* matchingTriggers.matchJob(
            { jobId, afterProfileId: batch.next },
            { discard: true },
          );
        }
      }),
    matchJobs: ({ profileId, jobIds }) =>
      Effect.gen(function* () {
        const store = yield* PipelineStore.Service;
        const profile = yield* Profile.Service;
        // shortcut: unpaged, and complete pairs are not filtered here (matchMissing skips them);
        // fine while profiles have few versions.
        const pairs = yield* Restate.run(
          "list-included-pairs",
          Effect.gen(function* () {
            const requested = [...new Set(jobIds)];
            const excluded = new Set<string>(
              yield* (yield* JobExclusions).excludedJobIds(profileId, requested),
            );
            const structured = (yield* store.findJobAnalyses(
              requested.filter((jobId) => !excluded.has(jobId)),
            ))
              .filter(({ structured }) => structured !== null)
              .map(({ jobId }) => jobId);
            const versions = yield* analyzedVersions(
              yield* profile.listProfilesReadyResumeVersionIds([profileId]),
            );
            return structured.flatMap((jobId) =>
              versions
                .filter((version) => matchesJob(version.matchingScope, jobId))
                .map(({ resumeVersionId }) => ({ profileId, resumeVersionId, jobId })),
            );
          }),
          { success: Schema.Array(matchPairSchema), error: Schema.Never },
        );
        yield* requestFillMatches(pairs);
      }),
  },
  // Per handler, so no service-level `maxAttempts` reaches `matchJob`: a lost page leaves the job
  // unmatched for those importers until they import it again, so its steps (no step `retry`) and
  // invocation retry without a limit, backing off, then pause (default `onDefect`).
  {
    handlers: {
      matchResumeVersion: { retryPolicy: unlimitedRetryPolicy },
      matchJob: { retryPolicy: unlimitedRetryPolicy },
      matchJobs: { retryPolicy: unlimitedRetryPolicy },
    },
  },
);

/** The `ResumeAnalysis` key: the resume version ID; a key that is not one is a defect. */
const currentResumeVersionId = Restate.key.pipe(
  Effect.flatMap(Schema.decodeEffect(resumeVersionIdSchema)),
  Effect.orDie,
);

/** Structures the version's Markdown unless its analysis is ready; whether it is ready now. */
const analyzeResume = (resumeVersionId: ResumeVersionId, profileId: ProfileId, markdown: string) =>
  Effect.gen(function* () {
    const store = yield* PipelineStore.Service;
    const status = yield* Restate.run(
      "start-resume-analysis",
      Effect.gen(function* () {
        const [analysis] = yield* store.findResumeAnalyses([resumeVersionId]);
        if (analysis?.status === "ready") return "ready" as const;
        yield* store.startResumeAnalysis(resumeVersionId, profileId);
        return "processing" as const;
      }),
      { success: Schema.Literals(["ready", "processing"]), error: Schema.Never },
    );
    if (status === "ready") return;
    // Retryable model failures get three step attempts; then any model failure dies, the
    // invocation fails and `Restate.onError` marks the analysis failed.
    yield* Restate.run(
      "structure-resume",
      Effect.gen(function* () {
        // Checked again in this step: a retry after its write committed must not call the model.
        const [analysis] = yield* store.findResumeAnalyses([resumeVersionId]);
        if (analysis?.status === "ready") return;
        const structured = yield* (yield* StructuredResumeService.Service).extract(markdown);
        yield* store.completeResumeAnalysis(resumeVersionId, structured);
      }),
      { success: Schema.Void, error: modelErrorSchema, retry: { while: isRetryableModelError } },
    ).pipe(
      Effect.orDie,
      Restate.onError(() =>
        Restate.run("fail-resume-analysis", store.failResumeAnalysis(resumeVersionId), {
          success: Schema.Void,
          error: Schema.Never,
        }).pipe(Effect.orDie),
      ),
    );
  });

const resumeAnalysisHandlers = ResumeAnalysis.toLayer(
  {
    onResumeVersionAdded: ({ profileId, resumeVersionId }) =>
      Effect.gen(function* () {
        const profile = yield* Profile.Service;
        if (resumeVersionId !== (yield* currentResumeVersionId)) {
          return yield* Effect.logWarning("ResumeVersionAdded ignored: not this object's version", {
            resumeVersionId,
          });
        }
        // The event may come from an operator through ingress: act only on the profile's own
        // version with ready text.
        const version = yield* Restate.run(
          "read-resume-version",
          Effect.map(profile.getResumeVersion(resumeVersionId), (version) =>
            version?.profileId === profileId && version.textStatus === "ready"
              ? { markdown: version.markdown, nonMatchable: version.nonMatchable }
              : null,
          ),
          {
            success: Schema.NullOr(
              Schema.Struct({
                markdown: Schema.NullOr(Schema.String),
                nonMatchable: Schema.Boolean,
              }),
            ),
            error: Schema.Never,
          },
        );
        if (!version || version.markdown === null) {
          return yield* Effect.logWarning(
            "ResumeVersionAdded ignored: not a version of the profile with ready text",
            { profileId, resumeVersionId },
          );
        }
        // A non-matchable version is never analyzed; every matching path requires a ready analysis, so
        // this one check also keeps it out of matching.
        if (version.nonMatchable) return;
        yield* analyzeResume(resumeVersionId, profileId, version.markdown);
        // Also when the analysis already existed: starts only missing matches.
        yield* matchingTriggers.matchResumeVersion(
          { resumeVersionId, afterJobId: null },
          { discard: true },
        );
      }),
  },
  // Bounded steps, then a defect fails the invocation, so `Restate.onError` marks it failed.
  { onDefect: "fail", runRetry: { maxAttempts: 3, initialInterval: "2 seconds" } },
);

/** The pipeline's Restate handlers, with their dependencies. */
export const PipelineRestateHandlers = Layer.mergeAll(
  jobAnalysisStepsHandlers,
  jobAnalysisHandlers,
  jobAnalysisBackfillHandlers,
  resumeAnalysisHandlers,
  jobMatchingHandlers,
  importsHandlers,
  pairMatchingHandlers,
  matchingTriggersHandlers,
).pipe(
  Layer.provide([
    PipelineStore.layer,
    Profile.layer,
    Postings.layer,
    StructuredJob.layer,
    StructuredResumeService.layer,
    Classify.layer,
    MatchingCore.layer,
  ]),
);
