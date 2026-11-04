/**
 * Implements job search's Restate contracts; {@link JobSearchRestateHandlers} registers
 * them with the Restate endpoint. Step services run one durable step per invocation, so a step's
 * retries never interrupt another; a defect fails the invocation at once, and its caller dies too.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";

import { type UserId, userIdSchema } from "#lib/auth";
import { Classify } from "#packages/classify/service";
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

import { runImport } from "./lib/job-import";
import {
  assessCriterionsStep,
  classifyMatchStep,
  fillMatch,
  recomputeMatch,
  requestFillMatches,
  requestRecomputeMatch,
} from "./lib/match";
import { JobSearchStore } from "./lib/store";
import {
  JobImportBatch,
  JobListSync,
  JobImports,
  JobMatching,
  MatchRecomputation,
  PairMatching,
  MatchingTriggers,
} from "./restate";
import {
  type ImportBatch,
  JobNotPrepared,
  listImportsOutputSchema,
  type RecomputeMatchInput,
} from "./schema";

const jobImportBatch = Restate.client(JobImportBatch);
const jobImports = Restate.client(JobImports);
const matchRecomputation = Restate.client(MatchRecomputation);
const matchingTriggers = Restate.client(MatchingTriggers);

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
 * Saves a job to the user's job list unless an entry exists (creating the profile on first use),
 * then, after that write, only while the entry is not deleted and once the job copy has its
 * structured job, lists the user's ready resumes and starts matching each against the job, except
 * `except`. A job analyzed later is matched by `JobListSync.onJobAnalysisChanged`; a resume that becomes
 * ready later by `MatchingTriggers.onResumeReady`.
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
  yield* requestFillMatches(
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
  { assessCriterions: assessCriterionsStep, classifyMatch: classifyMatchStep },
  handlerOptions,
);

const jobImportBatchHandlers = JobImportBatch.toLayer(
  {
    run: ({ userId, batch }) =>
      runImport(batch, {
        saveJob: (jobId) => matchSavedJob(userId, jobId).pipe(Effect.orDie),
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
        yield* requestRecomputeMatch(pair);
      }),
  },
  handlerOptions,
);

const pairMatchingHandlers = PairMatching.toLayer(
  {
    // A defect fails only this pair.
    matchMissing: fillMatch,
    recompute: recomputeMatch,
  },
  isolatedHandlerOptions,
);

/** Savers handled per `fanOutMatching` invocation. */
const fanOutBatchSize = 200;

/** Retries without an attempt limit, backing off to one minute. */
const jobListSyncRetryPolicy = {
  initialInterval: "1 second",
  maxInterval: "1 minute",
  exponentiationFactor: 2,
} as const;

const matchingTriggersHandlers = MatchingTriggers.toLayer(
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
        yield* requestFillMatches(structuredJobIds.map((jobId) => ({ resumeVersionId, jobId })));
      }),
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
        yield* requestFillMatches(
          batch.resumeVersionIds.map((resumeVersionId) => ({ resumeVersionId, jobId })),
        );
        if (batch.next !== null) {
          yield* matchingTriggers.fanOutMatching(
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
  },
  // Per handler, so no service-level `maxAttempts` reaches `fanOutMatching`: a lost fan-out leaves
  // the job unmatched until its next analysis event, so its steps (no step `retry`) and invocation
  // retry without a limit, backing off, then pause (default `onDefect`), as `JobListSync`.
  {
    handlers: {
      onResumeReady: isolatedHandlerOptions,
      fanOutMatching: { retryPolicy: jobListSyncRetryPolicy },
    },
  },
);

const jobListSyncHandlers = JobListSync.toLayer(
  {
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
          yield* matchingTriggers.fanOutMatching(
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
    retryPolicy: jobListSyncRetryPolicy,
  },
);

/** Job search's Restate handlers, with their dependencies. */
export const JobSearchRestateHandlers = Layer.mergeAll(
  jobMatchingHandlers,
  jobImportBatchHandlers,
  jobImportsHandlers,
  matchRecomputationHandlers,
  pairMatchingHandlers,
  matchingTriggersHandlers,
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
