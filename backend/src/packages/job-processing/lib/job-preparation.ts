/**
 * A job's preparation, as its stored job holds it: the structured job and each job classifier
 * result, each complete or absent. A job is prepared once its structured job is stored; job
 * classifier results do not affect that. `JobPreparation` runs each operation as one durable step.
 */
import { Effect, Struct } from "effect";

import { classify } from "#packages/classify";
import { jobClassifierResultsSchema } from "#packages/classify/schema";
import { extractStructuredJob } from "#packages/structured-job";

import type { ComputeResultError, StructureJobError } from "../restate";
import { JobProcessingStore } from "./store";

/** Classifiers whose results are stored on a job: they read only its Job Markdown. */
type JobClassifierId = keyof typeof jobClassifierResultsSchema.Type;

/** Every job classifier. */
export const jobClassifierIds = Struct.keys(jobClassifierResultsSchema.fields);

/*
 * Each operation below computes one job preparation result and is one durable step: it reads what
 * is stored, skips work already done, and stores only what is absent. Stored results win over
 * concurrent candidates, so later steps read the stored winners rather than anything computed here.
 */

/** Extracts and stores the job's structured job from its stored Job Markdown, unless stored. */
export const structureJob = Effect.fn("JobPreparation.structureJob")(function* (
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
export const classifyJob = Effect.fn("JobPreparation.classifyJob")(function* (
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
