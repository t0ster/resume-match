/**
 * A job's preparation, as its stored job holds it: the structured job and each job classifier
 * result, each complete or absent. A job is prepared once its structured job is stored; job
 * classifier results do not affect that. `JobPreparation` runs each operation as one durable step.
 */
import { Effect } from "effect";

import type { JobClassifierId } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import type { JobId } from "#packages/structured-job/schema";
import { StructuredJob } from "#packages/structured-job/service";

import type { ComputeResultError, StructureJobError } from "../restate";
import { JobProcessingStore } from "./store";

/*
 * Each operation below computes one job preparation result and is one durable step: it reads what
 * is stored, skips work already done, and stores only what is absent. Stored results win over
 * concurrent candidates, so later steps read the stored winners rather than anything computed here.
 */

/** Extracts and stores the job's structured job from its stored Job Markdown, unless stored. */
export const structureJob = Effect.fn("structureJob")(function* (
  jobId: JobId,
): Effect.fn.Return<void, StructureJobError, JobProcessingStore.Service | StructuredJob.Service> {
  const { markdown, structured } = yield* (yield* JobProcessingStore.Service).findJobPreparation(
    jobId,
  );
  if (structured) return;
  yield* (yield* JobProcessingStore.Service).saveJobPreparation(jobId, {
    structured: yield* (yield* StructuredJob.Service).extract(markdown),
    classifierResults: {},
  });
});

/** Computes and stores one job classifier result from the stored Job Markdown, unless stored. */
export const classifyJob = Effect.fn("classifyJob")(function* (
  jobId: JobId,
  classifier: JobClassifierId,
): Effect.fn.Return<void, ComputeResultError, JobProcessingStore.Service | Classify.Service> {
  const { markdown, classifierResults } =
    yield* (yield* JobProcessingStore.Service).findJobPreparation(jobId);
  if (classifierResults[classifier]) return;
  const result = yield* (yield* Classify.Service).classify({ classifier, jobMarkdown: markdown });
  yield* (yield* JobProcessingStore.Service).saveJobPreparation(jobId, {
    classifierResults: { [classifier]: result },
  });
});
