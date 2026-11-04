/**
 * Implements the job catalog's Restate contracts; {@link JobCatalogRestateHandlers} registers
 * them with the Restate endpoint. Step services run one durable step per invocation, so a step's
 * retries never interrupt another; a defect fails the invocation at once, and its caller dies too.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Result, Schema } from "effect";

import { jobClassifierIdSchema } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import { JobSources } from "#packages/job-sources/service";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";
import { StructuredJob } from "#packages/structured-job/service";

import { importStep } from "./lib/import-step";
import { findOrFetchStoredJob } from "./lib/job-fetching";
import { classifyJob, structureJob } from "./lib/job-preparation";
import { JobCatalogStore } from "./lib/store";
import {
  computeResultError,
  findJobError,
  JobFetching,
  JobPreparation,
  JobUrlPreparation,
  structureJobError,
} from "./restate";
import { type JobChanged, jobChangedSchema } from "./schema";
import { JobChangedListener } from "./service";

/** One durable import step with the import pipeline's retry decisions; shared with job processing. */
export { importStep };

const jobFetching = Restate.client(JobFetching);
const jobPreparation = Restate.client(JobPreparation);

/**
 * Every handler: steps get three attempts, the first retry after two seconds, then a defect fails
 * the invocation at once, so callers die or get an error instead of waiting, and `Restate.onError`
 * cleanup runs.
 */
const handlerOptions = {
  onDefect: "fail",
  runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
} as const;

/** Jobs read per journaled step by `backfillJobChanges`. */
const backfillBatchSize = 100;

/**
 * After a job write step (or one that skipped its write): reads the job's persisted list facts and
 * revision in a separate journaled step, then sends them to the listener outside the step, so the
 * send is journaled once. Write steps keep their names and results, for replay of older journals.
 */
const notifyJobChanged = (jobId: JobId) =>
  Effect.gen(function* () {
    const store = yield* JobCatalogStore.Service;
    const change = yield* Restate.run("read-job-snapshot", store.findJobChange(jobId), {
      success: jobChangedSchema,
      error: Schema.Never,
    });
    yield* (yield* JobChangedListener).jobChanged(change);
  });

/**
 * Computes every absent job classifier result, each its own `JobPreparation` call with its own
 * retries. Expected failures are not reported, so a later call computes what is still absent.
 */
export const computeJobClassifierResults = (jobId: JobId) =>
  Restate.all(
    jobClassifierIdSchema.literals.map((classifier) =>
      Restate.result(jobPreparation.classifyJob({ jobId, classifier })),
    ),
  ).pipe(Restate.asVoid);

const jobFetchingHandlers = JobFetching.toLayer(
  {
    findOrFetchJob: (url) =>
      importStep("find-or-fetch-job", findOrFetchStoredJob(url), {
        success: jobIdSchema,
        error: findJobError,
      }).pipe(Effect.tap(notifyJobChanged)),
  },
  handlerOptions,
);

const jobPreparationHandlers = JobPreparation.toLayer(
  {
    structureJob: (jobId) =>
      importStep("structure-job", structureJob(jobId), {
        success: Schema.Void,
        error: structureJobError,
      }).pipe(Effect.andThen(notifyJobChanged(jobId))),
    classifyJob: ({ jobId, classifier }) =>
      importStep(`classify-${classifier}`, classifyJob(jobId, classifier), {
        success: Schema.Void,
        error: computeResultError,
      }).pipe(Effect.andThen(notifyJobChanged(jobId))),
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
    backfillJobChanges: () =>
      Effect.gen(function* () {
        const store = yield* JobCatalogStore.Service;
        const listener = yield* JobChangedListener;
        let afterJobId: JobId | null = null;
        let jobs = 0;
        for (let batch = 0; ; batch++) {
          const changes: ReadonlyArray<JobChanged> = yield* Restate.run(
            `read-job-changes-${batch}`,
            store.listJobChanges(afterJobId, backfillBatchSize),
            { success: Schema.Array(jobChangedSchema), error: Schema.Never },
          );
          for (const change of changes) yield* listener.jobChanged(change);
          jobs += changes.length;
          const last = changes.at(-1);
          if (!last || changes.length < backfillBatchSize) return { jobs };
          afterJobId = last.jobId;
        }
      }),
  },
  handlerOptions,
);

/** The job catalog's Restate handlers, with their dependencies. */
export const JobCatalogRestateHandlers = Layer.mergeAll(
  jobFetchingHandlers,
  jobPreparationHandlers,
  jobUrlPreparationHandlers,
).pipe(
  Layer.provide([JobCatalogStore.layer, StructuredJob.layer, Classify.layer, JobSources.layer]),
);
