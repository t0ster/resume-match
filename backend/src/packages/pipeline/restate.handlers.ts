/**
 * Implements the pipeline's Restate contracts; {@link PipelineRestateHandlers} registers them with
 * the Restate endpoint. Step services run one durable step per invocation, so a step's retries
 * never interrupt another.
 */
import { Restate } from "@t0ster/restate-effect";
import { Semaphore } from "@t0ster/restate-effect/semaphore";
import { Effect, Layer, Result, Schema } from "effect";

import { type UserId, userIdSchema } from "#lib/auth";
import { isRetryableModelError, modelErrorSchema } from "#lib/llm/errors";
import { jobClassifierIdSchema } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import { MatchingCore } from "#packages/matching-core/service";
import { JobFetching } from "#packages/postings/restate";
import type { StoredPosting } from "#packages/postings/schema";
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
import { classifyJob, structureJob } from "./lib/job-analysis";
import { isBatchComplete, runImport, searchFailureMessages } from "./lib/job-import";
import {
  assessCriterionsStep,
  classifyMatchStep,
  fillMatch,
  requestFillMatches,
} from "./lib/match";
import { PipelineStore } from "./lib/store";
import {
  JobAnalysis,
  JobAnalysisBackfill,
  JobImportBatch,
  JobImports,
  JobMatching,
  JobAnalysisSteps,
  MatchingTriggers,
  PairMatching,
  ResumeAnalysis,
  type StructureJobError,
  structureJobError,
} from "./restate";
import {
  type ImportBatch,
  type ImportOutcome,
  type JobAnalysis as StoredJobAnalysis,
  jobAnalysisSchema,
  listImportsOutputSchema,
} from "./schema";
import { JobAnalysisChangedListener, JobImportedListener } from "./service";

const jobFetching = Restate.Client.orDie(Restate.client(JobFetching));
const jobImportBatch = Restate.client(JobImportBatch);
const jobImports = Restate.client(JobImports);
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
 * Records that the user imported the posting (creating the profile on first use), publishes
 * `JobImported`, starts the job's analysis (it computes only absent results, so a known job's
 * incomplete analysis is retried) and, once the job has its structured job, starts matching it
 * against the user's analyzed resumes. A job analyzed later is matched by `MatchingTriggers.matchJob`;
 * a resume analyzed later by `MatchingTriggers.matchResumeVersion`.
 */
const importJob = Effect.fn("importJob")(function* (userId: UserId, stored: StoredPosting) {
  const store = yield* PipelineStore.Service;
  const profile = yield* Profile.Service;
  const { jobId } = stored;
  const { profileId, structured } = yield* Restate.run(
    "record-import",
    Effect.gen(function* () {
      const profileId = yield* profile.ensureProfileId(userId);
      yield* store.recordImport(profileId, jobId);
      const analysis = yield* store.getJobAnalysis(jobId);
      return { profileId, structured: analysis?.structured != null };
    }),
    {
      success: Schema.Struct({ profileId: profileIdSchema, structured: Schema.Boolean }),
      error: Schema.Never,
    },
  );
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
    Effect.flatMap(profile.listProfilesReadyResumeVersionIds([profileId]), analyzedVersions),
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

const jobImportBatchHandlers = JobImportBatch.toLayer(
  {
    run: ({ userId, batch }) =>
      runImport(batch, {
        saveJob: (stored) => importJob(userId, stored).pipe(Effect.orDie),
        saveProgress: (progress) =>
          jobImports.key(userId).saveProgress(progress, { discard: true }).pipe(Effect.orDie),
      }),
  },
  handlerOptions,
);

/** The `JobImports` key: the user ID; a key that is not one is a defect. */
const currentUserId = Restate.key.pipe(
  Effect.flatMap(Schema.decodeEffect(userIdSchema)),
  Effect.orDie,
);

/** The user's batches as `JobImports` state stores them, newest submission first. */
const getBatches = Effect.map(
  Restate.state.get("batches", listImportsOutputSchema),
  (batches): ReadonlyArray<ImportBatch> => batches ?? [],
);
const setBatches = (batches: ReadonlyArray<ImportBatch>) =>
  Restate.state.set("batches", listImportsOutputSchema, batches);

const jobImportsHandlers = JobImports.toLayer(
  {
    importUrls: ({ batchId, urls }) =>
      Effect.gen(function* () {
        const batches = yield* getBatches;
        const listed = batches.find((batch) => batch.batchId === batchId);
        if (listed) return listed;
        // One outcome per distinct URL, in submission order; a read search gives way to its job URLs.
        const outcomes = new Map<string, ImportOutcome>();
        const addPending = (url: URL) => {
          if (!outcomes.has(url.href)) outcomes.set(url.href, { url, status: "pending" });
        };
        for (const url of urls) {
          if (!Postings.isSearchUrl(url)) {
            addPending(url);
            continue;
          }
          if (outcomes.has(url.href)) continue;
          const read = yield* Restate.result(jobFetching.searchJobUrls(url));
          if (Result.isSuccess(read)) read.success.forEach(addPending);
          else
            outcomes.set(url.href, {
              url,
              status: "failed",
              error: searchFailureMessages[read.failure._tag],
            });
        }
        const batch: ImportBatch = {
          batchId,
          createdAt: yield* Restate.now,
          urls: [...outcomes.values()],
        };
        yield* setBatches([batch, ...batches]);
        if (isBatchComplete(batch)) {
          // A finished batch stays listed, and its batch ID deduplicated, for a day.
          yield* jobImports
            .key(yield* Restate.key)
            .removeBatch(batchId, { discard: true, delay: "1 day" });
        } else {
          yield* jobImportBatch.run({ userId: yield* currentUserId, batch }, { discard: true });
        }
        return batch;
      }),
    listImports: () => getBatches,
    saveProgress: (progress) =>
      Effect.gen(function* () {
        const batches = yield* getBatches;
        const listed = batches.find((batch) => batch.batchId === progress.batchId);
        if (!listed || isBatchComplete(listed)) return;
        yield* setBatches(
          batches.map((batch) => (batch.batchId === progress.batchId ? progress : batch)),
        );
        if (isBatchComplete(progress)) {
          // A finished batch stays listed, and its batch ID deduplicated, for a day.
          yield* jobImports
            .key(yield* Restate.key)
            .removeBatch(progress.batchId, { discard: true, delay: "1 day" });
        }
      }),
    removeBatch: (batchId) =>
      Effect.gen(function* () {
        const batches = yield* getBatches;
        yield* setBatches(batches.filter((batch) => batch.batchId !== batchId));
      }),
  },
  handlerOptions,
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
            // Every pair: matchMissing skips complete ones and retries failed or incomplete ones.
            return {
              profileId: analysis.profileId,
              jobIds,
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
            const versions = (yield* analyzedVersions(
              yield* profile.listProfilesReadyResumeVersionIds(profileIds),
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
  },
  // Per handler, so no service-level `maxAttempts` reaches `matchJob`: a lost page leaves the job
  // unmatched for those importers until they import it again, so its steps (no step `retry`) and
  // invocation retry without a limit, backing off, then pause (default `onDefect`).
  {
    handlers: {
      matchResumeVersion: { retryPolicy: unlimitedRetryPolicy },
      matchJob: { retryPolicy: unlimitedRetryPolicy },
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
        const markdown = yield* Restate.run(
          "read-resume-version",
          Effect.map(profile.getResumeVersion(resumeVersionId), (version) =>
            version?.profileId === profileId && version.textStatus === "ready"
              ? version.markdown
              : null,
          ),
          { success: Schema.NullOr(Schema.String), error: Schema.Never },
        );
        if (markdown === null) {
          return yield* Effect.logWarning(
            "ResumeVersionAdded ignored: not a version of the profile with ready text",
            { profileId, resumeVersionId },
          );
        }
        yield* analyzeResume(resumeVersionId, profileId, markdown);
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
  jobImportBatchHandlers,
  jobImportsHandlers,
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
