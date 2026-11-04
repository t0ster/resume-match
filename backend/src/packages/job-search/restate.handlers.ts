/**
 * Implements job search's Restate contracts; {@link JobSearchRestateHandlers} registers
 * them with the Restate endpoint. Step services run one durable step per invocation, so a step's
 * retries never interrupt another; a defect fails the invocation at once, and its caller dies too.
 */
import { Restate } from "@t0ster/restate-effect";
import { Array, Effect, Layer, Schema } from "effect";

import { type UserId, userIdSchema } from "#lib/auth";
import { isRetryableModelError, type ModelError, modelErrorSchema } from "#lib/llm";
import { matchClassifierIdSchema } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import { JobFetching } from "#packages/job-catalog/restate";
import { JobCatalog } from "#packages/job-catalog/service";
import { MatchingCore } from "#packages/matching-core/service";
import {
  profileIdSchema,
  ResumeNotFound,
  ResumeNotReady,
  type ResumeVersionId,
  resumeVersionIdSchema,
} from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";

import {
  ImportBatchPlan,
  type ImportBatchPlanUpdate,
  type ImportBatchStep,
  type SettledImportBatchStep,
} from "./lib/import-batch-plan";
import { classifyMatch, assessCriterions } from "./lib/job-matching";
import { JobSearchStore } from "./lib/store";
import {
  JobImportBatch,
  JobListSync,
  JobImports,
  JobMatching,
  type MatchPair,
  MatchingIncomplete,
  MatchRecomputation,
  PairMatching,
  ResumeReadyMatching,
} from "./restate";
import {
  type ImportBatch,
  JobNotPrepared,
  listImportsOutputSchema,
  type RecomputeMatchInput,
} from "./schema";

const jobFetching = Restate.client(JobFetching);
const jobMatching = Restate.client(JobMatching);
const jobImportBatch = Restate.client(JobImportBatch);
const jobImports = Restate.client(JobImports);
const matchRecomputation = Restate.client(MatchRecomputation);
const pairMatching = Restate.client(PairMatching);
const jobListSync = Restate.client(JobListSync);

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
 * Computes every absent result of one pair's match: its criterion assessments, then each match
 * classifier result, each its own `JobMatching` call, one after another. With `recompute`, stored
 * results are replaced. Fails with {@link MatchingIncomplete} when any result could not be
 * computed.
 */
// Sequential, not `Restate.all`: a defect then stops before the next call starts, so no child
// call is still running when the pair's invocation ends and the next one is admitted.
const computeMatch = Effect.fn("computeMatch")(function* ({
  resumeVersionId,
  jobId,
  recompute,
}: MatchPair & { recompute: boolean }) {
  const results = [
    yield* Restate.result(jobMatching.assessCriterions({ resumeVersionId, jobId, recompute })),
  ];
  for (const classifier of matchClassifierIdSchema.literals) {
    results.push(
      yield* Restate.result(
        jobMatching.classifyMatch({ resumeVersionId, jobId, classifier, recompute }),
      ),
    );
  }
  const errors = Array.getFailures(results);
  if (errors.length > 0) {
    return yield* new MatchingIncomplete({ failed: errors.length, total: results.length, errors });
  }
});

/** The {@link PairMatching} key of a pair. */
const pairKey = ({ resumeVersionId, jobId }: MatchPair) => JSON.stringify([resumeVersionId, jobId]);

/**
 * Starts matching each pair's absent results without waiting: each pair is its own
 * {@link PairMatching} invocation, so its failure or defect never reaches this caller or another
 * pair.
 */
const startPairMatching = (pairs: ReadonlyArray<MatchPair>) =>
  Effect.forEach(
    pairs,
    (pair) => pairMatching.key(pairKey(pair)).matchMissing(pair, { discard: true }),
    { discard: true },
  );

/** Model failures worth another step attempt; the handler layer's `runRetry` bounds attempts. */
const modelRetry = { while: (error: ModelError) => isRetryableModelError(error) };

/**
 * Saves a job to the user's job list unless an entry exists (creating the profile on first use),
 * then, after that write, only while the entry is not deleted and once the job copy has its
 * structured job, lists the user's ready resumes and starts matching each against the job, except
 * `except`. A job analyzed later is matched by `JobListSync.onJobAnalysisChanged`; a resume that becomes
 * ready later by {@link ResumeReadyMatching}.
 */
const matchSavedJob = Effect.fn("matchSavedJob")(function* (
  userId: UserId,
  jobId: JobId,
  except?: ResumeVersionId,
) {
  const store = yield* JobSearchStore.Service;
  const profile = yield* Profile.Service;
  const { active, structured } = yield* Restate.run(
    "save-job",
    Effect.flatMap(profile.ensureProfileId(userId), (profileId) => store.saveJob(profileId, jobId)),
    {
      success: Schema.Struct({ active: Schema.Boolean, structured: Schema.Boolean }),
      error: Schema.Never,
    },
  );
  // A job deleted from the list stays deleted: no automatic matching.
  if (!active || !structured) return;
  const resumeVersionIds = yield* Restate.run(
    "list-ready-resumes",
    profile
      .listReadyResumeVersions(userId)
      .pipe(Effect.map((resumes) => resumes.map(({ resumeVersionId }) => resumeVersionId))),
    { success: Schema.Array(resumeVersionIdSchema), error: Schema.Never },
  );
  yield* startPairMatching(
    resumeVersionIds
      .filter((resumeVersionId) => resumeVersionId !== except)
      .map((resumeVersionId) => ({ resumeVersionId, jobId })),
  );
});

/** Fails with {@link JobNotPrepared} unless the job copy has its structured job. */
const ensureJobPrepared = Effect.fn("ensureJobPrepared")(function* (jobId: JobId) {
  const store = yield* JobSearchStore.Service;
  const prepared = yield* Restate.run(
    "is-job-structured",
    Effect.map(store.findJobAnalysis(jobId), ({ structured }) => structured !== null),
    { success: Schema.Boolean, error: Schema.Never },
  );
  if (!prepared) return yield* new JobNotPrepared({ jobId });
});

/** Checks the user's resume and the job before matching; the resume's version to match. */
const ensureMatchReady = Effect.fn("ensureMatchReady")(function* (input: RecomputeMatchInput) {
  const profile = yield* Profile.Service;
  const version = yield* Restate.run(
    "find-owned-resume-version",
    profile.findOwnedResumeVersion(input.userId, input.resumeId),
    {
      success: Schema.UndefinedOr(
        Schema.Struct({
          resumeVersionId: resumeVersionIdSchema,
          status: Schema.Literals(["processing", "ready", "failed"]),
        }),
      ),
      error: Schema.Never,
    },
  );
  if (version === undefined) return yield* new ResumeNotFound({ resumeId: input.resumeId });
  if (version.status !== "ready") return yield* new ResumeNotReady({ resumeId: input.resumeId });
  yield* ensureJobPrepared(input.jobId);
  return version.resumeVersionId;
});

const jobMatchingHandlers = JobMatching.toLayer(
  {
    assessCriterions: ({ resumeVersionId, jobId, recompute }) =>
      Restate.run("assess-criterions", assessCriterions(resumeVersionId, jobId, recompute), {
        success: Schema.Void,
        error: modelErrorSchema,
        retry: modelRetry,
      }).pipe(
        // Matching ended for good without criterion assessments: a declared failure or a defect.
        Restate.onError(() =>
          Effect.gen(function* () {
            const store = yield* JobSearchStore.Service;
            yield* Restate.run(
              "mark-match-failed",
              store.markMatchingFailed(resumeVersionId, jobId),
              {
                success: Schema.Void,
                error: Schema.Never,
              },
            );
          }).pipe(Effect.orDie),
        ),
      ),
    classifyMatch: ({ resumeVersionId, jobId, classifier, recompute }) =>
      Restate.run(
        `classify-${classifier}`,
        classifyMatch(resumeVersionId, jobId, classifier, recompute),
        { success: Schema.Void, error: modelErrorSchema, retry: modelRetry },
      ),
  },
  handlerOptions,
);

/** Starts a fetching step; its outcome never fails, and a defect stops the batch. */
const runStep = (
  step: Extract<ImportBatchStep, { kind: "find-job" }>,
): Restate.Durable<SettledImportBatchStep, never, Restate.Invocation> =>
  Restate.result(jobFetching.findOrFetchJob(step.url)).pipe(
    Restate.map((result) => ({ step, result })),
  );

/**
 * Runs each step the plan returns and publishes the progress it reports. Fetching steps run
 * concurrently; a match step runs inline (save the job, then for an analyzed job list ready resumes
 * and start pair matching) and settles once matching is started.
 */
const runPlan = Effect.fn("runPlan")(function* (userId: UserId, plan: ImportBatchPlan) {
  const pending = new Map<ImportBatchStep, Restate.Fiber<SettledImportBatchStep, never>>();
  const updates: ImportBatchPlanUpdate[] = [];
  const apply = Effect.fn(function* () {
    for (let update = updates.shift(); update; update = updates.shift()) {
      for (const step of update.steps) {
        if (step.kind === "match-job") {
          yield* matchSavedJob(userId, step.jobId);
          updates.push(plan.settle({ step }));
        } else pending.set(step, yield* Restate.fork(runStep(step)));
      }
      if (update.progress) {
        yield* jobImports.key(userId).saveProgress(update.progress, { discard: true });
      }
    }
  });
  updates.push(plan.start());
  yield* apply();
  while (pending.size > 0) {
    const settled = yield* Restate.raceAll([...pending.values()].map(Restate.join));
    pending.delete(settled.step);
    updates.push(plan.settle(settled));
    yield* apply();
  }
});

const jobImportBatchHandlers = JobImportBatch.toLayer(
  {
    run: ({ userId, batch }) => {
      const plan = new ImportBatchPlan(batch);
      return runPlan(userId, plan).pipe(
        Restate.onError(() =>
          Effect.gen(function* () {
            yield* Effect.logError("Import batch stopped", {
              batchId: batch.id,
              invocationId: yield* Restate.currentInvocationId,
            });
            yield* jobImports.key(userId).saveProgress(plan.stop());
          }).pipe(Effect.orDie),
        ),
      );
    },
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

const matchRecomputationHandlers = MatchRecomputation.toLayer(
  {
    start: (input) =>
      Effect.gen(function* () {
        const resumeVersionId = yield* ensureMatchReady(input);
        // The requested pair is recomputed by `run`; the job's other pairs match absent results.
        yield* matchSavedJob(input.userId, input.jobId, resumeVersionId);
        yield* matchRecomputation.run(input, { discard: true });
      }),
    run: (input) =>
      Effect.gen(function* () {
        const pair = { resumeVersionId: yield* ensureMatchReady(input), jobId: input.jobId };
        yield* pairMatching.key(pairKey(pair)).recompute(pair);
      }),
  },
  handlerOptions,
);

const pairMatchingHandlers = PairMatching.toLayer(
  {
    // Matching failures stay visible on the stored match; a defect fails only this pair.
    matchMissing: (pair) =>
      computeMatch({ ...pair, recompute: false }).pipe(
        Effect.catchTag("MatchingIncomplete", () => Effect.void),
      ),
    recompute: (pair) => computeMatch({ ...pair, recompute: true }),
  },
  isolatedHandlerOptions,
);

const resumeReadyMatchingHandlers = ResumeReadyMatching.toLayer(
  {
    onResumeReady: ({ userId, resumeId, resumeVersionId }) =>
      Effect.gen(function* () {
        const profile = yield* Profile.Service;
        const store = yield* JobSearchStore.Service;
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
        const structuredJobIds = yield* Restate.run(
          "list-saved-jobs",
          Effect.flatMap(profile.findProfileId(userId), (profileId) =>
            profileId ? store.listStructuredSavedJobIds(profileId) : Effect.succeed([]),
          ),
          { success: Schema.Array(jobIdSchema), error: Schema.Never },
        );
        yield* startPairMatching(structuredJobIds.map((jobId) => ({ resumeVersionId, jobId })));
      }),
  },
  isolatedHandlerOptions,
);

/** Savers handled per `fanOutMatching` invocation. */
const fanOutBatchSize = 200;

const jobListSyncHandlers = JobListSync.toLayer(
  {
    fanOutMatching: ({ jobId, afterProfileId }) =>
      Effect.gen(function* () {
        const store = yield* JobSearchStore.Service;
        const profile = yield* Profile.Service;
        const batch = yield* Restate.run(
          "list-unmatched-resumes",
          Effect.gen(function* () {
            // The page bounds savers per invocation, not pairs: a saver may have several ready versions.
            const profileIds = yield* store.listJobSavers(jobId, afterProfileId, fanOutBatchSize);
            const versions = yield* profile.listProfilesReadyResumeVersionIds(profileIds);
            const matched = new Set(
              (yield* store.findMatches(versions, [jobId])).map((m) => m.resumeVersionId),
            );
            return {
              resumeVersionIds: versions.filter((version) => !matched.has(version)),
              next: profileIds.length < fanOutBatchSize ? null : (profileIds.at(-1) ?? null),
            };
          }),
          {
            success: Schema.Struct({
              resumeVersionIds: Schema.Array(resumeVersionIdSchema),
              next: Schema.NullOr(profileIdSchema),
            }),
            error: Schema.Never,
          },
        );
        yield* startPairMatching(
          batch.resumeVersionIds.map((resumeVersionId) => ({ resumeVersionId, jobId })),
        );
        if (batch.next !== null) {
          yield* jobListSync.fanOutMatching(
            { jobId, afterProfileId: batch.next },
            { discard: true },
          );
          return;
        }
        // After the last page's sends are journaled: dispatch is complete, matching may still run.
        yield* Restate.run("mark-matching-fanned-out", store.markMatchingFannedOut(jobId), {
          success: Schema.Void,
          error: Schema.Never,
        });
      }),

    onJobChanged: (event) =>
      Effect.gen(function* () {
        const store = yield* JobSearchStore.Service;
        yield* Restate.run("save-job-facts", store.saveJobPosting(event), {
          success: Schema.Void,
          error: Schema.Never,
        });
      }),
    onJobAnalysisChanged: (event) =>
      Effect.gen(function* () {
        const store = yield* JobSearchStore.Service;
        yield* Restate.run("save-job-analysis", store.saveJobAnalysis(event), {
          success: Schema.Void,
          error: Schema.Never,
        });
        const fanOut = yield* Restate.run(
          "needs-matching-fan-out",
          store.needsMatchingFanOut(event.jobId),
          { success: Schema.Boolean, error: Schema.Never },
        );
        if (fanOut) {
          yield* jobListSync.fanOutMatching(
            { jobId: event.jobId, afterProfileId: null },
            { discard: true },
          );
        }
      }),
  },
  /*
   * A dropped event would leave the job list stale until the next write or backfill, so never fail
   * for good: the step and the invocation retry without an attempt limit, backing off to one
   * minute; a persistent defect retries, then pauses rather than permanently failing. The upserts
   * are revision-guarded, and matching computes only absent results, so retries are harmless.
   */
  {
    runRetry: { initialInterval: "1 second", maxInterval: "1 minute", exponentiationFactor: 2 },
    retryPolicy: { initialInterval: "1 second", maxInterval: "1 minute", exponentiationFactor: 2 },
  },
);

/** Job search's Restate handlers, with their dependencies. */
export const JobSearchRestateHandlers = Layer.mergeAll(
  jobMatchingHandlers,
  jobImportBatchHandlers,
  jobImportsHandlers,
  matchRecomputationHandlers,
  pairMatchingHandlers,
  resumeReadyMatchingHandlers,
  jobListSyncHandlers,
).pipe(
  Layer.provide([
    JobSearchStore.layer,
    Profile.layer,
    JobCatalog.layer,
    Classify.layer,
    MatchingCore.layer,
  ]),
);
