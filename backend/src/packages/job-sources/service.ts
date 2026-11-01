/**
 * Job sources: fetches a job page through `job-scraper` and converts the crawled job to a
 * source-independent job. job-sources owns source-to-job conversion; job-scraper owns site
 * recognition and page parsing. No database access. Expected HTTP, page and conversion failures are the errors in `./schema`;
 * unexpected failures are defects. A job's ID comes from its URL alone: the package's plain
 * `identifyJob`, not a service method.
 */
export * as JobSources from "./service";

import { Context, Effect, Layer } from "effect";

import { JobScraper } from "#packages/job-scraper/service";

import { crawledJobMetadata, crawledJobToJob } from "./lib/crawled-job";
import type * as JobSourcesSchema from "./schema";

export interface Interface {
  /** Fetches one job page and converts it to a job with its offline state and no structured job. */
  readonly fetchJob: (
    url: URL,
  ) => Effect.Effect<JobSourcesSchema.FetchedJob, JobSourcesSchema.FetchJobError>;
}

/** Jobs of supported job sites, by URL. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-sources/JobSources",
) {}

/** Fetches through `JobScraper.layer`, which requires the HTTP client. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const jobScraper = yield* JobScraper.Service;

    return Service.of({
      fetchJob: Effect.fn("JobSources.fetchJob")(function* (url) {
        const crawled = yield* jobScraper.jobPageToMarkdown(url);
        const job = yield* crawledJobToJob(url, crawled);
        return { job, sourceMetadata: crawledJobMetadata(crawled) };
      }),
    });
  }),
).pipe(Layer.provide(JobScraper.layer));
