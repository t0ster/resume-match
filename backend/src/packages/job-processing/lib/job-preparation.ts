/**
 * A job's preparation, as its stored job holds it: the structured job and each job classifier
 * result, each complete or absent. A job is prepared once its structured job is stored; job
 * classifier results do not affect that. Callers compute absent results with
 * {@link computeStructuredJob} and {@link computeJobClassifierResults}, each call its own
 * `JobPreparation` invocation with its own retries, and check preparation with
 * {@link ensureJobPrepared}.
 */
import * as restate from "@restatedev/restate-sdk";
import { Effect, Schema, Struct } from "effect";

import { type RestateCall, typedHandler, typedService } from "#lib/restate-effect";
import { classify } from "#packages/classify";
import { jobClassifierResultsSchema } from "#packages/classify/schema";
import { databaseFailureSchema } from "#packages/db/effect-database";
import { extractStructuredJob } from "#packages/structured-job";
import { jobSchema } from "#packages/structured-job/schema";

import {
  type ComputeResultError,
  JobNotPrepared,
  type StructureJobError,
  computeResultErrorSchema,
  structureJobErrorSchema,
} from "./errors";
import { runImportStep } from "./import-step";
import { JobProcessingStore } from "./store";

/** Classifiers whose results are stored on a job: they read only its Job Markdown. */
type JobClassifierId = keyof typeof jobClassifierResultsSchema.Type;

/** Every job classifier. */
const jobClassifierIds = Struct.keys(jobClassifierResultsSchema.fields);

/**
 * Extracts and stores the job's structured job, unless stored; settles once it is stored or
 * could not be computed.
 */
export function computeStructuredJob(
  ctx: restate.Context,
  jobId: string,
): RestateCall<void, StructureJobError> {
  return jobPreparation.client(ctx).structureJob(jobId);
}

/**
 * Computes every absent job classifier result, each its own `JobPreparation` call with its own
 * retries. Settles once every call settled; expected failures are not reported, so a later call
 * computes what is still absent. A defect or cancellation of any call rejects.
 */
export function computeJobClassifierResults(
  ctx: restate.Context,
  jobId: string,
): restate.RestatePromise<void> {
  const preparation = jobPreparation.client(ctx);
  return restate.RestatePromise.all(
    jobClassifierIds.map((classifier) =>
      preparation.classifyJob({ jobId, classifier }).settled(() => undefined),
    ),
  ).map((_, defect) => {
    if (defect !== undefined) throw defect;
  });
}

/** Fails with {@link JobNotPrepared} unless the job is stored with its structured job. */
export const ensureJobPrepared = Effect.fn("JobPreparation.ensureJobPrepared")(function* (
  ctx: restate.Context,
  jobId: string,
) {
  const prepared = yield* runImportStep(
    ctx,
    "is-job-structured",
    (yield* JobProcessingStore.Service).isJobStructured(jobId),
    databaseFailureSchema,
  );
  if (!prepared) return yield* new JobNotPrepared({ jobId });
});

const jobIdSchema = jobSchema.fields.id;

/** Computes a stored job's absent preparation results; called through this module only. */
export const jobPreparation = typedService(
  "JobPreparation",
  {
    /** Extracts and stores the job's structured job, unless stored. */
    structureJob: typedHandler(
      { input: jobIdSchema, failure: structureJobErrorSchema },
      (ctx, jobId) =>
        runImportStep(ctx, "structure-job", structureJob(jobId), structureJobErrorSchema),
    ),
    /** Computes and stores one job classifier result, unless stored. */
    classifyJob: typedHandler(
      {
        input: Schema.Struct({ jobId: jobIdSchema, classifier: Schema.Literals(jobClassifierIds) }),
        failure: computeResultErrorSchema,
      },
      (ctx, { jobId, classifier }) =>
        runImportStep(
          ctx,
          `classify-${classifier}`,
          classifyJob(jobId, classifier),
          computeResultErrorSchema,
        ),
    ),
  },
  { ingressPrivate: true },
);

/*
 * Each operation below computes one job preparation result and is one durable step: it reads what
 * is stored, skips work already done, and stores only what is absent. Stored results win over
 * concurrent candidates, so later steps read the stored winners rather than anything computed here.
 */

/** Extracts and stores the job's structured job from its stored Job Markdown, unless stored. */
const structureJob = Effect.fn("JobPreparation.structureJob")(function* (
  jobId: string,
): Effect.fn.Return<void, StructureJobError, JobProcessingStore.Service> {
  const { markdown, structured } = yield* (yield* JobProcessingStore.Service).findJobPreparation(
    jobId,
  );
  if (structured) return;
  yield* (yield* JobProcessingStore.Service).saveJobPreparation(jobId, {
    structured: yield* extractStructuredJob(markdown),
    classifierResults: {},
  });
});

/** Computes and stores one job classifier result from the stored Job Markdown, unless stored. */
const classifyJob = Effect.fn("JobPreparation.classifyJob")(function* (
  jobId: string,
  classifier: JobClassifierId,
): Effect.fn.Return<void, ComputeResultError, JobProcessingStore.Service> {
  const { markdown, classifierResults } =
    yield* (yield* JobProcessingStore.Service).findJobPreparation(jobId);
  if (classifierResults[classifier]) return;
  const { classifier: _, ...result } = yield* classify({ classifier, jobMarkdown: markdown });
  yield* (yield* JobProcessingStore.Service).saveJobPreparation(jobId, {
    classifierResults: { [classifier]: result },
  });
});
