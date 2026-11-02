/**
 * Implements job processing's Restate contracts; {@link JobProcessingRestateHandlers} registers
 * them with the Restate endpoint. Step services run one durable step per invocation, so a step's
 * retries never interrupt another; a defect fails the invocation at once, and its caller dies too.
 */
import { Restate } from "@t0ster/restate-effect";
import { Array, Effect, Layer, Result, Schema } from "effect";

import { type UserId, userIdSchema } from "#lib/auth";
import { jobClassifierIdSchema, matchClassifierIdSchema } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import { JobSources } from "#packages/job-sources/service";
import { MatchingCore } from "#packages/matching-core/service";
import {
  ResumeNotFound,
  ResumeNotReady,
  type ResumeVersionId,
  resumeVersionIdSchema,
} from "#packages/profile/schema";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";
import { StructuredJob } from "#packages/structured-job/service";

import {
  ImportBatchPlan,
  type ImportBatchPlanUpdate,
  type ImportBatchStep,
  type SettledImportBatchStep,
} from "./lib/import-batch-plan";
import { importStep } from "./lib/import-step";
import { findOrFetchStoredJob } from "./lib/job-fetching";
import { classifyMatch, assessCriterions } from "./lib/job-matching";
import { classifyJob, structureJob } from "./lib/job-preparation";
import { JobProcessingStore } from "./lib/store";
import {
  computeResultError,
  findJobError,
  JobFetching,
  JobImportBatch,
  JobImports,
  JobMatching,
  JobPreparation,
  JobUrlPreparation,
  MatchingIncomplete,
  structureJobError,
  MatchRecomputation,
} from "./restate";
import {
  type ImportBatch,
  JobNotPrepared,
  listImportsOutputSchema,
  type RecomputeMatchInput,
} from "./schema";

const jobFetching = Restate.client(JobFetching);
const jobPreparation = Restate.client(JobPreparation);
const jobMatching = Restate.client(JobMatching);
const jobImportBatch = Restate.client(JobImportBatch);
const jobImports = Restate.client(JobImports);
const matchRecomputation = Restate.client(MatchRecomputation);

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
 * Computes every absent job classifier result, each its own `JobPreparation` call with its own
 * retries. Expected failures are not reported, so a later call computes what is still absent.
 */
const computeJobClassifierResults = (jobId: JobId) =>
  Restate.all(
    jobClassifierIdSchema.literals.map((classifier) =>
      Restate.result(jobPreparation.classifyJob({ jobId, classifier })),
    ),
  ).pipe(Restate.asVoid);

/**
 * Computes every absent result of each resume version's match for a prepared job: its criterion
 * assessments and each match classifier result, each its own `JobMatching` call. With `recompute`,
 * stored results are replaced. Fails with {@link MatchingIncomplete} when any result could not be
 * computed.
 */
const computeMatches = ({
  jobId,
  resumeVersionIds,
  recompute = false,
}: {
  jobId: JobId;
  resumeVersionIds: ReadonlyArray<ResumeVersionId>;
  recompute?: boolean;
}) =>
  Restate.all(
    resumeVersionIds.flatMap((resumeVersionId) => [
      Restate.result(jobMatching.assessCriterions({ resumeVersionId, jobId, recompute })),
      ...matchClassifierIdSchema.literals.map((classifier) =>
        Restate.result(
          jobMatching.classifyMatch({ resumeVersionId, jobId, classifier, recompute }),
        ),
      ),
    ]),
  ).pipe(
    Restate.filterOrFail(
      (results) => results.every(Result.isSuccess),
      (results) => {
        const errors = Array.getFailures(results);
        return new MatchingIncomplete({ failed: errors.length, total: results.length, errors });
      },
    ),
    Restate.asVoid,
  );

/** Fails with {@link JobNotPrepared} unless the job is stored with its structured job. */
const ensureJobPrepared = Effect.fn("ensureJobPrepared")(function* (jobId: JobId) {
  const store = yield* JobProcessingStore.Service;
  const prepared = yield* Restate.run("is-job-structured", store.isJobStructured(jobId), {
    success: Schema.Boolean,
    error: Schema.Never,
  });
  if (!prepared) return yield* new JobNotPrepared({ jobId });
});

/** Checks the user's resume and the job before matching; the resume's version to match. */
const ensureMatchReady = Effect.fn("ensureMatchReady")(function* (input: RecomputeMatchInput) {
  const store = yield* JobProcessingStore.Service;
  const version = yield* Restate.run(
    "find-owned-resume-version",
    store.findOwnedResumeVersion(input),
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

const jobFetchingHandlers = JobFetching.toLayer(
  {
    findOrFetchJob: (url) =>
      importStep("find-or-fetch-job", findOrFetchStoredJob(url), {
        success: jobIdSchema,
        error: findJobError,
      }),
  },
  handlerOptions,
);

const jobPreparationHandlers = JobPreparation.toLayer(
  {
    structureJob: (jobId) =>
      importStep("structure-job", structureJob(jobId), {
        success: Schema.Void,
        error: structureJobError,
      }),
    classifyJob: ({ jobId, classifier }) =>
      importStep(`classify-${classifier}`, classifyJob(jobId, classifier), {
        success: Schema.Void,
        error: computeResultError,
      }),
  },
  handlerOptions,
);

const jobMatchingHandlers = JobMatching.toLayer(
  {
    assessCriterions: ({ resumeVersionId, jobId, recompute }) =>
      importStep("assess-criterions", assessCriterions(resumeVersionId, jobId, recompute), {
        success: Schema.Void,
        error: computeResultError,
      }).pipe(
        // Matching ended for good without criterion assessments: a declared failure or a defect.
        Restate.onError(() =>
          Effect.gen(function* () {
            const store = yield* JobProcessingStore.Service;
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
      importStep(
        `classify-${classifier}`,
        classifyMatch(resumeVersionId, jobId, classifier, recompute),
        { success: Schema.Void, error: computeResultError },
      ),
  },
  handlerOptions,
);

/** Starts a step; its outcome never fails, and a defect stops the batch. */
const runStep = (
  step: ImportBatchStep,
  readyResumeVersionIds: ReadonlyArray<ResumeVersionId>,
): Restate.Durable<SettledImportBatchStep, never, Restate.Invocation> => {
  switch (step.kind) {
    case "find-job":
      return Restate.result(jobFetching.findOrFetchJob(step.url)).pipe(
        Restate.map((result) => ({ step, result })),
      );
    case "structure-job":
      return Restate.result(jobPreparation.structureJob(step.jobId)).pipe(
        Restate.map((result) => ({ step, result })),
      );
    case "classify-job":
      return computeJobClassifierResults(step.jobId).pipe(Restate.map(() => ({ step })));
    case "match-job":
      return Restate.result(
        computeMatches({ jobId: step.jobId, resumeVersionIds: readyResumeVersionIds }),
      ).pipe(Restate.map(() => ({ step })));
  }
};

/** Runs each step the plan returns, concurrently, and publishes the progress it reports. */
const runPlan = Effect.fn("runPlan")(function* (userId: UserId, plan: ImportBatchPlan) {
  const store = yield* JobProcessingStore.Service;
  const readyResumeVersionIds = yield* Restate.run(
    "list-ready-resumes",
    store.listReadyResumeVersionIds(userId),
    { success: Schema.Array(resumeVersionIdSchema), error: Schema.Never },
  );
  const pending = new Map<ImportBatchStep, Restate.Fiber<SettledImportBatchStep, never>>();
  const apply = Effect.fn(function* ({ steps, progress }: ImportBatchPlanUpdate) {
    for (const step of steps)
      pending.set(step, yield* Restate.fork(runStep(step, readyResumeVersionIds)));
    if (progress) yield* jobImports.key(userId).saveProgress(progress, { discard: true });
  });
  yield* apply(plan.start());
  while (pending.size > 0) {
    const settled = yield* Restate.raceAll([...pending.values()].map(Restate.join));
    pending.delete(settled.step);
    yield* apply(plan.settle(settled));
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
        yield* ensureMatchReady(input);
        yield* matchRecomputation.run(input, { discard: true });
      }),
    run: (input) =>
      Effect.gen(function* () {
        const resumeVersionId = yield* ensureMatchReady(input);
        yield* computeMatches({
          jobId: input.jobId,
          resumeVersionIds: [resumeVersionId],
          recompute: true,
        });
      }),
  },
  handlerOptions,
);

const jobUrlPreparationHandlers = JobUrlPreparation.toLayer(
  {
    prepareJob: ({ url }) =>
      Effect.gen(function* () {
        const jobId = yield* jobFetching.findOrFetchJob(url);
        const [structured] = yield* Restate.all([
          Restate.result(jobPreparation.structureJob(jobId)),
          computeJobClassifierResults(jobId),
        ]);
        if (Result.isFailure(structured)) return yield* Effect.fail(structured.failure);
        return { jobId };
      }),
  },
  handlerOptions,
);

export const JobProcessingRestateHandlers = Layer.mergeAll(
  jobFetchingHandlers,
  jobPreparationHandlers,
  jobMatchingHandlers,
  jobImportBatchHandlers,
  jobImportsHandlers,
  matchRecomputationHandlers,
  jobUrlPreparationHandlers,
).pipe(
  Layer.provide([
    JobProcessingStore.layer,
    StructuredJob.layer,
    Classify.layer,
    MatchingCore.layer,
    JobSources.layer,
  ]),
);
