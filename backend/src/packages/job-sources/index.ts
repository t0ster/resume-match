/**
 * Job sources: fetches a job page through `job-scraper` and converts the crawled job to a
 * source-independent job; `./service` does the fetching. job-sources owns source-to-job
 * conversion; job-scraper owns site recognition and page parsing. No database access.
 *
 * @packageDocumentation
 */
import { Effect, Schema } from "effect";

import { jobPageId } from "#packages/job-scraper";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";

import type { IdentifyJobError } from "./schema";

/**
 * The ID the job at `url` has once fetched, from the URL alone: no network access. URL
 * variants of one job posting share it, so a stored job can be found before fetching.
 */
export const identifyJob = Effect.fn("JobSources.identifyJob")(function* (
  url: URL,
): Effect.fn.Return<JobId, IdentifyJobError> {
  // A site's page ID that is not a job ID is a scraper defect.
  return yield* Schema.decodeEffect(jobIdSchema)(yield* jobPageId(url)).pipe(Effect.orDie);
});
