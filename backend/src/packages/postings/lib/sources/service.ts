/** The job sources service, its interface and layer. */
export * as JobSources from "./service";

import { Context, Effect, Layer } from "effect";

import { JobScraper } from "#packages/job-scraper/service";

import { crawledJobMetadata, crawledJobToJob } from "./crawled-job";
import { extractSalary } from "./salary";
import type * as JobSourcesSchema from "./schema";

export interface Interface {
  /**
   * Fetches one job page and converts it to a job with its offline state and no structured job.
   * The source's own salary wins; only when it states none is a salary extracted from the Job
   * Markdown by one model call, null when that finds none.
   */
  readonly fetchJob: (
    url: URL,
  ) => Effect.Effect<JobSourcesSchema.FetchedJob, JobSourcesSchema.FetchJobError>;
}

/** Job sources: fetches job pages via job-scraper and converts them to jobs; no database; expected failures in `./schema`. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/postings/JobSources",
) {}

/** Fetches through `JobScraper.layer`, which requires the HTTP client. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const jobScraper = yield* JobScraper.Service;

    return Service.of({
      fetchJob: Effect.fn("fetchJob")(function* (url) {
        const crawled = yield* jobScraper.jobPageToMarkdown(url);
        const converted = yield* crawledJobToJob(url, crawled);
        const job =
          converted.salary === null
            ? { ...converted, salary: yield* extractSalary(converted) }
            : converted;
        return { job, sourceMetadata: crawledJobMetadata(crawled) };
      }),
    });
  }),
).pipe(Layer.provide(JobScraper.layer));
