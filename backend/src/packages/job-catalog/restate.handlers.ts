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

/** The job catalog's Restate handlers, with their dependencies. */
export const JobCatalogRestateHandlers = Layer.mergeAll(
  jobFetchingHandlers,
  jobPreparationHandlers,
  jobUrlPreparationHandlers,
).pipe(
  Layer.provide([JobCatalogStore.layer, StructuredJob.layer, Classify.layer, JobSources.layer]),
);
