/**
 * A job's analysis results, as the store holds them: the structured job and each job classifier
 * result, each complete or absent. `JobPreparation` runs each operation as one durable step: it
 * reads what is stored, skips work already done, and stores only what is absent. Stored results
 * win over concurrent candidates.
 */
import { Effect } from "effect";

import type { ModelError } from "#lib/llm";
import type { JobClassifierId } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import { JobCatalog } from "#packages/job-catalog/service";
import type { JobId } from "#packages/structured-job/schema";
import { StructuredJob } from "#packages/structured-job/service";

import type { StructureJobError } from "../restate";
import { JobAnalysisStore } from "./store";

/** The job's Job Markdown from job-catalog; an absent job is a defect. */
const readJobMarkdown = Effect.fnUntraced(function* (jobId: JobId) {
  const job = yield* (yield* JobCatalog.Service).getJob(jobId).pipe(Effect.orDie);
  return job.markdown;
});

/** Extracts and stores the job's structured job from its Job Markdown, unless stored. */
export const structureJob = Effect.fn("structureJob")(function* (
  jobId: JobId,
): Effect.fn.Return<
  void,
  StructureJobError,
  JobAnalysisStore.Service | JobCatalog.Service | StructuredJob.Service
> {
  const store = yield* JobAnalysisStore.Service;
  if ((yield* store.getJobAnalysis(jobId))?.structured) return;
  const markdown = yield* readJobMarkdown(jobId);
  yield* store.saveStructuredJob(jobId, yield* (yield* StructuredJob.Service).extract(markdown));
});

/** Computes and stores one job classifier result from the Job Markdown, unless stored. */
export const classifyJob = Effect.fn("classifyJob")(function* (
  jobId: JobId,
  classifier: JobClassifierId,
): Effect.fn.Return<
  void,
  ModelError,
  JobAnalysisStore.Service | JobCatalog.Service | Classify.Service
> {
  const store = yield* JobAnalysisStore.Service;
  if ((yield* store.getJobAnalysis(jobId))?.classifiers[classifier]) return;
  const jobMarkdown = yield* readJobMarkdown(jobId);
  const result = yield* (yield* Classify.Service).classify({ classifier, jobMarkdown });
  yield* store.saveJobClassifierResult(jobId, classifier, result);
});
