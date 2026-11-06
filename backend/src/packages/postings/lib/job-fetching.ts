/**
 * Storing a crawled job: `JobFetching.findOrFetchJob` finds a stored job first, crawls absent ones
 * through a `SiteFetchSlot`, then stores them with {@link storeCrawledJob} as one durable step.
 */
import { Effect } from "effect";

import type { CrawledJob } from "#packages/job-scraper/schema";
import type { JobId } from "#packages/structured-job/schema";

import type { StoredPosting } from "../schema";
import type { ConvertJobError } from "./sources/schema";
import { JobSources } from "./sources/service";
import { PostingsStore } from "./store";

/**
 * Converts a crawled job page to a job and stores it, unless a job with that ID is stored by
 * now: a stored job's Job Markdown stays the input of its results. Returns the stored posting.
 */
export const storeCrawledJob = Effect.fn("storeCrawledJob")(function* (
  url: URL,
  jobId: JobId,
  crawled: CrawledJob,
): Effect.fn.Return<StoredPosting, ConvertJobError, PostingsStore.Service | JobSources.Service> {
  const store = yield* PostingsStore.Service;
  // Stored meanwhile, or by an earlier attempt of this step: no conversion or model call again.
  const stored = yield* store.findJob(jobId);
  if (stored) return stored;
  const fetched = yield* (yield* JobSources.Service).crawledToFetchedJob(url, crawled);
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
