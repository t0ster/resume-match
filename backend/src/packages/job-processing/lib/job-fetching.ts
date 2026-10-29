/**
 * A job found by URL: identified from the URL, and fetched and stored only when no job with that
 * ID is stored. Callers find a URL's job with {@link findOrFetchJob}, a `JobFetching` invocation
 * with its own retries.
 */
import type * as restate from "@restatedev/restate-sdk";
import { Effect } from "effect";

import { type RestateCall, typedHandler, typedService } from "#lib/restate-effect";
import { fetchJob, identifyJob } from "#packages/job-sources";

import { prepareJobInputSchema } from "../schema";
import { type FindJobError, findJobErrorSchema } from "./errors";
import { runImportStep } from "./import-step";
import { JobProcessingStore } from "./store";

/** The ID of the job at the URL; fetches and stores the job only when it is not stored. */
export function findOrFetchJob(ctx: restate.Context, url: URL): RestateCall<string, FindJobError> {
  return jobFetching.client(ctx).findOrFetchJob(url);
}

/** Finds stored jobs by URL and fetches absent ones; called through this module only. */
export const jobFetching = typedService(
  "JobFetching",
  {
    /** The ID of the job at the URL; fetches and stores the job only when it is not stored. */
    findOrFetchJob: typedHandler(
      { input: prepareJobInputSchema.fields.url, failure: findJobErrorSchema },
      (ctx, url) =>
        runImportStep(ctx, "find-or-fetch-job", findOrFetchStoredJob(url), findJobErrorSchema),
    ),
  },
  { ingressPrivate: true },
);

/**
 * The ID of the job at `url`, fetching and storing it only when no job with that ID is stored.
 * A stored job is never fetched again: its Job Markdown stays the input of its results. One
 * durable step.
 */
const findOrFetchStoredJob = Effect.fn("JobFetching.findOrFetchStoredJob")(function* (
  url: URL,
): Effect.fn.Return<string, FindJobError, JobProcessingStore.Service> {
  const jobId = yield* identifyJob(url);
  if (yield* (yield* JobProcessingStore.Service).isJobStored(jobId)) return jobId;
  const fetched = yield* fetchJob(url);
  if (fetched.job.id !== jobId) {
    return yield* Effect.die(
      new Error(`Fetched job ${fetched.job.id} at ${url.href}, not ${jobId}`),
    );
  }
  // A concurrently stored job wins; its Job Markdown is kept.
  yield* (yield* JobProcessingStore.Service).saveFetchedJob(fetched);
  return jobId;
});
