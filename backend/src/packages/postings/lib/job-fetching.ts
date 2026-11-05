/**
 * A job found by URL: identified from the URL, and fetched and stored only when no job with that
 * ID is stored. `JobFetching` runs it as one durable step.
 */
import { Effect } from "effect";

import type { FindJobError } from "../restate";
import type { StoredPosting } from "../schema";
import { identifyJob } from "./sources/identify-job";
import { JobSources } from "./sources/service";
import { PostingsStore } from "./store";

/**
 * The stored posting at `url`, fetching and storing it only when no job with that ID is stored.
 * A stored job is never fetched again: its Job Markdown stays the input of its results. One
 * durable step.
 */
export const findOrFetchStoredJob = Effect.fn("findOrFetchStoredJob")(function* (
  url: URL,
): Effect.fn.Return<StoredPosting, FindJobError, PostingsStore.Service | JobSources.Service> {
  const jobId = yield* identifyJob(url);
  const store = yield* PostingsStore.Service;
  const stored = yield* store.findJob(jobId);
  if (stored) return stored;
  const fetched = yield* (yield* JobSources.Service).fetchJob(url);
  if (fetched.job.id !== jobId) {
    return yield* Effect.die(
      new Error(`Fetched job ${fetched.job.id} at ${url.href}, not ${jobId}`),
    );
  }
  // A concurrently stored job wins; its Job Markdown is kept.
  yield* store.saveFetchedJob(fetched);
  const saved = yield* store.findJob(jobId);
  if (!saved) return yield* Effect.die(new Error(`Job ${jobId} is not stored after saving`));
  return saved;
});
