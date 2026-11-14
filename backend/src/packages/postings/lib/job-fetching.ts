/**
 * Storing a job: `JobFetching.findOrFetchJob` finds a stored job first, crawls absent ones through
 * `SiteFetch`, then stores them with {@link storeCrawledJob}; `JobFetching.storeSubmittedPosting`
 * stores a submitted posting with {@link storeSubmittedPosting}; each as one durable step.
 */
import { Effect } from "effect";

import type { CrawledJob } from "#packages/job-scraper/schema";
import type { JobId } from "#packages/structured-job/schema";

import type { SubmittedPosting } from "../schema";
import type { ConvertJobError, FetchedJob } from "./sources/schema";
import { JobSources } from "./sources/service";
import { PostingsStore } from "./store";

/**
 * Converts a job with `convert` and stores it, unless a job with that ID is stored by now: a
 * stored job's Job Markdown stays the input of its results. Returns the stored posting.
 */
const storeJob = Effect.fnUntraced(function* <R>(
  url: URL,
  jobId: JobId,
  convert: Effect.Effect<FetchedJob, ConvertJobError, R>,
) {
  const store = yield* PostingsStore.Service;
  // Stored meanwhile, or by an earlier attempt of this step: no conversion or model call again.
  const stored = yield* store.findJob(jobId);
  if (stored) return stored;
  const fetched = yield* convert;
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

/** Converts a crawled job page to a job and stores it, as {@link storeJob}. */
export const storeCrawledJob = Effect.fn("storeCrawledJob")(function* (
  url: URL,
  jobId: JobId,
  crawled: CrawledJob,
) {
  const sources = yield* JobSources.Service;
  return yield* storeJob(url, jobId, sources.crawledToFetchedJob(url, crawled));
});

/** Converts a submitted posting to the job `jobId` and stores it, as {@link storeJob}. */
export const storeSubmittedPosting = Effect.fn("storeSubmittedPosting")(function* (
  jobId: JobId,
  posting: SubmittedPosting,
) {
  const sources = yield* JobSources.Service;
  return yield* storeJob(
    posting.metadata.url,
    jobId,
    sources.submittedToFetchedJob(jobId, posting),
  );
});
