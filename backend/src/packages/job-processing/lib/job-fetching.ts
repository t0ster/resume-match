/**
 * A job found by URL: identified from the URL, and fetched and stored only when no job with that
 * ID is stored. `JobFetching` runs it as one durable step.
 */
import { Effect } from "effect";

import { identifyJob } from "#packages/job-sources";
import { JobSources } from "#packages/job-sources/service";
import type { JobId } from "#packages/structured-job/schema";

import type { FindJobError } from "../restate";
import { JobProcessingStore } from "./store";

/**
 * The ID of the job at `url`, fetching and storing it only when no job with that ID is stored.
 * A stored job is never fetched again: its Job Markdown stays the input of its results. One
 * durable step.
 */
export const findOrFetchStoredJob = Effect.fn("findOrFetchStoredJob")(function* (
  url: URL,
): Effect.fn.Return<JobId, FindJobError, JobProcessingStore.Service | JobSources.Service> {
  const jobId = yield* identifyJob(url);
  if (yield* (yield* JobProcessingStore.Service).isJobStored(jobId)) return jobId;
  const fetched = yield* (yield* JobSources.Service).fetchJob(url);
  if (fetched.job.id !== jobId) {
    return yield* Effect.die(
      new Error(`Fetched job ${fetched.job.id} at ${url.href}, not ${jobId}`),
    );
  }
  // A concurrently stored job wins; its Job Markdown is kept.
  yield* (yield* JobProcessingStore.Service).saveFetchedJob(fetched);
  return jobId;
});
