/**
 * Implements the pipeline's Restate contracts; {@link PipelineRestateHandlers} registers them with
 * the Restate endpoint. Step services run one durable step per invocation, so a step's retries
 * never interrupt another.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Result, Schema } from "effect";

import { type UserId, userIdSchema } from "#lib/auth";
import { isRetryableModelError, type ModelError, modelErrorSchema } from "#lib/llm";
import { jobClassifierIdSchema } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import { MatchingCore } from "#packages/matching-core/service";
import type { StoredPosting } from "#packages/postings/schema";
import { Postings } from "#packages/postings/service";
import { profileIdSchema, resumeVersionIdSchema } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";
import { StructuredJob } from "#packages/structured-job/service";

import { classifyJob, structureJob } from "./lib/job-analysis";
import { runImport } from "./lib/job-import";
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
  JobPreparation,
  MatchingTriggers,
  PairMatching,
  type StructureJobError,
  structureJobError,
} from "./restate";
import {
  type ImportBatch,
  type JobAnalysis as StoredJobAnalysis,
  jobAnalysisSchema,
  listImportsOutputSchema,
} from "./schema";
import { JobAnalysisChangedListener, JobImportedListener } from "./service";

const jobImportBatch = Restate.client(JobImportBatch);
const jobImports = Restate.client(JobImports);
const matchingTriggers = Restate.client(MatchingTriggers);

const jobPreparation = Restate.client(JobPreparation);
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
 * `JobPreparation` and backfill: no `runRetry` and no step `retry`, so a failed `Restate.run`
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
 * Defects are not handled here: without a step retry policy they fail the attempt, and the
 * invocation retries, then pauses.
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

const jobPreparationHandlers = JobPreparation.toLayer(
  {
    structureJob: (jobId) =>
      runWithDeclaredRetries(
        "structure-job",
        structureJob(jobId),
        { success: Schema.Void, error: structureJobError },
        isRetryableStructureJobError,
      ).pipe(
        Effect.andThen(notifyJobAnalysisChanged(jobId)),
        // Right after the structured job is stored: match the job with its importers' resumes.
        Effect.flatMap((structured) =>
          structured
            ? matchingTriggers.matchJob({ jobId, afterProfileId: null }, { discard: true })
            : Effect.void,
        ),
        Effect.asVoid,
      ),
    classifyJob: ({ jobId, classifier }) =>
      runWithDeclaredRetries(
        `classify-${classifier}`,
        classifyJob(jobId, classifier),
        { success: Schema.Void, error: modelErrorSchema },
        (error: ModelError) => isRetryableModelError(error),
      ).pipe(Effect.andThen(notifyJobAnalysisChanged(jobId)), Effect.asVoid),
  },
  analysisHandlerOptions,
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
        const calls = [
          ...(stored?.structured ? [] : [jobPreparation.structureJob(jobId)]),
          ...jobClassifierIdSchema.literals
            .filter((classifier) => !stored?.classifiers[classifier])
            .map((classifier) => jobPreparation.classifyJob({ jobId, classifier })),
        ].map((call) => Restate.result(call).pipe(Restate.asVoid));
        if (calls.length > 0) yield* Restate.all(calls);
      }),
  },
  /*
   * A dropped request would leave the job unanalyzed until the next import or backfill, so never fail
   * for good: retry without an attempt limit, backing off to one minute; a persistent defect
   * retries, then pauses. Failed analysis steps are expected failures here: their results stay
   * absent.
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

/**
 * Every handler: steps get three attempts, the first retry after two seconds, then a defect fails
 * the invocation at once, so callers die or get an error instead of waiting, and `Restate.onError`
 * cleanup runs.
 */
const handlerOptions = {
  onDefect: "fail",
  runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
} as const;

/**
 * New handlers: as {@link handlerOptions}, plus an explicit invocation retry policy of three
 * attempts, the first retry after two seconds.
 */
const isolatedHandlerOptions = {
  ...handlerOptions,
  retryPolicy: { maxAttempts: 3, initialInterval: "2 seconds" },
} as const;

/**
 * Records that the user imported the posting (creating the profile on first use), publishes
 * `JobImported`, starts the job's analysis (it computes only absent results, so a known job's
 * incomplete analysis is retried) and, once the job has its structured job, starts matching it
 * against the user's ready resumes. A job analyzed later is matched by `MatchingTriggers.matchJob`;
 * a resume that becomes ready later by `MatchingTriggers.onResumeReady`.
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
  const resumeVersionIds = yield* Restate.run(
    "list-ready-resumes",
    profile
      .listReadyResumeVersions(userId)
      .pipe(Effect.map((resumes) => resumes.map(({ resumeVersionId }) => resumeVersionId))),
    { success: Schema.Array(resumeVersionIdSchema), error: Schema.Never },
  );
  yield* requestFillMatches(
    resumeVersionIds.map((resumeVersionId) => ({ resumeVersionId, jobId, profileId })),
  );
});

const jobMatchingHandlers = JobMatching.toLayer(
  { assessCriterions: assessCriterionsStep, classifyMatch: classifyMatchStep },
  handlerOptions,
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
        if (batches.some((batch) => batch.id === batchId)) return { batchId };
        const batch: ImportBatch = {
          id: batchId,
          submittedAt: yield* Restate.now,
          status: "running",
          items: [...new Map(urls.map((url) => [url.href, url])).values()].map((url) => ({
            url,
            job: { status: "pending" },
          })),
        };
        yield* setBatches([batch, ...batches]);
        yield* jobImportBatch.run({ userId: yield* currentUserId, batch }, { discard: true });
        return { batchId };
      }),
    listImports: () => getBatches,
    saveProgress: (progress) =>
      Effect.gen(function* () {
        const batches = yield* getBatches;
        if (batches.find((batch) => batch.id === progress.id)?.status !== "running") return;
        yield* setBatches(batches.map((batch) => (batch.id === progress.id ? progress : batch)));
        if (progress.status !== "running") {
          // A finished batch stays listed, and its batch ID deduplicated, for a day.
          yield* jobImports
            .key(yield* Restate.key)
            .removeBatch(progress.id, { discard: true, delay: "1 day" });
        }
      }),
    removeBatch: (batchId) =>
      Effect.gen(function* () {
        const batches = yield* getBatches;
        yield* setBatches(batches.filter((batch) => batch.id !== batchId));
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

/** Retries without an attempt limit, backing off to one minute. */
const unlimitedRetryPolicy = {
  initialInterval: "1 second",
  maxInterval: "1 minute",
  exponentiationFactor: 2,
} as const;

const matchingTriggersHandlers = MatchingTriggers.toLayer(
  {
    onResumeReady: ({ userId, resumeId, resumeVersionId }) =>
      Effect.gen(function* () {
        const profile = yield* Profile.Service;
        const store = yield* PipelineStore.Service;
        // The event may come from an operator through ingress: act only on the user's own ready version.
        const owned = yield* Restate.run(
          "check-ready-resume",
          profile
            .listReadyResumeVersions(userId)
            .pipe(
              Effect.map((versions) =>
                versions.some(
                  (version) =>
                    version.resumeId === resumeId && version.resumeVersionId === resumeVersionId,
                ),
              ),
            ),
          { success: Schema.Boolean, error: Schema.Never },
        );
        if (!owned) {
          return yield* Effect.logWarning("ResumeReady ignored: not a ready resume of the user", {
            userId,
            resumeId,
            resumeVersionId,
          });
        }
        const imported = yield* Restate.run(
          "list-imported-jobs",
          Effect.gen(function* () {
            const profileId = yield* profile.findProfileId(userId);
            if (!profileId) return { profileId: null, jobIds: [] };
            return { profileId, jobIds: yield* store.listImportedStructuredJobIds(profileId) };
          }),
          {
            success: Schema.Struct({
              profileId: Schema.NullOr(profileIdSchema),
              jobIds: Schema.Array(jobIdSchema),
            }),
            error: Schema.Never,
          },
        );
        const { profileId } = imported;
        if (profileId === null) return;
        yield* requestFillMatches(
          imported.jobIds.map((jobId) => ({ resumeVersionId, jobId, profileId })),
        );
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
            const versions = yield* profile.listProfilesReadyResumeVersionIds(profileIds);
            const matched = new Set<string>(
              yield* store.findMatchedVersionIds(
                versions.map(({ resumeVersionId }) => resumeVersionId),
                jobId,
              ),
            );
            return {
              pairs: versions.filter(({ resumeVersionId }) => !matched.has(resumeVersionId)),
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
      onResumeReady: isolatedHandlerOptions,
      matchJob: { retryPolicy: unlimitedRetryPolicy },
    },
  },
);

/** The pipeline's Restate handlers, with their dependencies. */
export const PipelineRestateHandlers = Layer.mergeAll(
  jobPreparationHandlers,
  jobAnalysisHandlers,
  jobAnalysisBackfillHandlers,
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
    Classify.layer,
    MatchingCore.layer,
  ]),
);
