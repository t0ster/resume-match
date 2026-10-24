import { Effect } from "effect";

import { classify } from "#packages/classify";
import { fetchJob, identifyJob } from "#packages/job-sources";
import { extractStructuredJob } from "#packages/structured-job";

import type { ComputeResultError, FindJobError, StructureJobError } from "./errors";
import {
  type JobClassifierId,
  findJobPreparation,
  isJobStored,
  saveFetchedJob,
  saveJobPreparation,
} from "./store";

/*
 * Each operation below computes one job preparation result, or finds the job, and is one durable step:
 * it reads what is stored, skips work already done, and stores only what is absent. Stored
 * results win over concurrent candidates, so later steps read the stored winners rather than
 * anything computed here.
 */

/**
 * The ID of the job at `url`, fetching and storing it only when no job with that ID is stored.
 * A stored job is never fetched again: its Job Markdown stays the input of its results.
 */
export const findOrFetchJob = Effect.fn("JobProcessing.findOrFetchJob")(function* (
  url: string,
): Effect.fn.Return<string, FindJobError> {
  const pageUrl = new URL(url);
  const jobId = yield* identifyJob(pageUrl);
  if (yield* isJobStored(jobId)) return jobId;
  const fetched = yield* fetchJob(pageUrl);
  if (fetched.job.id !== jobId) {
    return yield* Effect.die(new Error(`Fetched job ${fetched.job.id} at ${url}, not ${jobId}`));
  }
  // A concurrently stored job wins; its Job Markdown is kept.
  yield* saveFetchedJob(fetched);
  return jobId;
});

/** Extracts and stores the job's structured job from its stored Job Markdown, unless stored. */
export const structureJob = Effect.fn("JobProcessing.structureJob")(function* (
  jobId: string,
): Effect.fn.Return<void, StructureJobError> {
  const { markdown, structured } = yield* findJobPreparation(jobId);
  if (structured) return;
  yield* saveJobPreparation(jobId, {
    structured: yield* extractStructuredJob(markdown),
    classifierResults: {},
  });
});

/** Computes and stores one job classifier result from the stored Job Markdown, unless stored. */
export const classifyJob = Effect.fn("JobProcessing.classifyJob")(function* (
  jobId: string,
  classifier: JobClassifierId,
): Effect.fn.Return<void, ComputeResultError> {
  const { markdown, classifierResults } = yield* findJobPreparation(jobId);
  if (classifierResults[classifier]) return;
  const { classifier: _, ...result } = yield* classify({ classifier, jobMarkdown: markdown });
  yield* saveJobPreparation(jobId, { classifierResults: { [classifier]: result } });
});
