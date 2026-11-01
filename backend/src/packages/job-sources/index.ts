/**
 * Job sources: fetches a job page through `job-scraper` and converts the crawled job to a
 * source-independent job. job-sources owns source-to-job conversion; job-scraper owns site
 * recognition and page parsing. No database access.
 *
 * @packageDocumentation
 */
import { Effect, Result, Schema } from "effect";

import { type CrawledJob, jobPageId, jobPageToMarkdown } from "#packages/job-scraper";
import { type Job, jobSchema } from "#packages/structured-job/schema";

import * as djinni from "./lib/djinni";
import {
  type FetchedJob,
  type FetchJobError,
  type IdentifyJobError,
  JobConversionFailed,
} from "./schema";

export { JobConversionFailed };
export type { FetchedJob, FetchJobError, IdentifyJobError } from "./schema";

/**
 * The ID the job at `url` has once fetched, from the URL alone: no network access. URL
 * variants of one job posting share it, so a stored job can be found before fetching.
 */
export const identifyJob = Effect.fn("JobSources.identifyJob")(function* (
  url: URL,
): Effect.fn.Return<string, IdentifyJobError> {
  return yield* jobPageId(url);
});

/** Fetches one job page and converts it to a job with its fetched offline state and no structured job. */
export const fetchJob = Effect.fn("JobSources.fetchJob")(function* (
  url: URL,
): Effect.fn.Return<FetchedJob, FetchJobError> {
  const crawled = yield* jobPageToMarkdown(url);
  const job = yield* crawledJobToJob(url, crawled);
  return { job, sourceMetadata: { ...crawled.metadata } };
});

/**
 * Converts a crawled job to a validated job, dispatching by `crawled.source`; preserves offline
 * state, without a structured job.
 */
const crawledJobToJob = Effect.fn("crawledJobToJob")(function* (
  url: URL,
  crawled: CrawledJob,
): Effect.fn.Return<Job, JobConversionFailed> {
  const parsed = Schema.decodeUnknownResult(jobSchema)(sourceJob(crawled));
  if (Result.isFailure(parsed)) {
    return yield* Effect.fail(
      new JobConversionFailed({ url: url.href, reason: parsed.failure.message }),
    );
  }
  return parsed.success;
});

/** The crawled job as an unvalidated encoded job; the return type makes the switch exhaustive. */
function sourceJob(crawled: CrawledJob): typeof jobSchema.Encoded {
  switch (crawled.source) {
    case "djinni":
      return djinni.documentToJob(crawled);
  }
}
