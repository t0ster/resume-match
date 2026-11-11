/** The job sources service, its interface and layer. */
export * as JobSources from "./service";

import { Context, Effect, Layer } from "effect";

import type { CrawledJob } from "#packages/job-scraper/schema";

import { crawledJobMetadata, crawledJobToJob } from "./crawled-job";
import { extractSalary } from "./salary";
import type * as JobSourcesSchema from "./schema";

export interface Interface {
  /**
   * Converts a crawled job page to a job with its offline state; makes no site request.
   * The source's own salary wins; only when it states none is a salary extracted from the Job
   * Markdown by one model call, null when that finds none.
   */
  readonly crawledToFetchedJob: (
    url: URL,
    crawled: CrawledJob,
  ) => Effect.Effect<JobSourcesSchema.FetchedJob, JobSourcesSchema.ConvertJobError>;
}

/** Job sources: converts job pages crawled via job-scraper to jobs; no database; expected failures in `./schema`. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/postings/JobSources",
) {}

/** Converts with the source modules; extracts salaries with `#lib/llm/effect-ai`. */
export const layer = Layer.succeed(
  Service,
  Service.of({
    crawledToFetchedJob: Effect.fn("crawledToFetchedJob")(function* (url, crawled) {
      const converted = yield* crawledJobToJob(url, crawled);
      const job =
        converted.salary === null
          ? { ...converted, salary: yield* extractSalary(converted) }
          : converted;
      return { job, sourceMetadata: crawledJobMetadata(crawled) };
    }),
  }),
);
