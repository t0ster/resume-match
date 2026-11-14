/** The job sources service, its interface and layer. */
export * as JobSources from "./service";

import { Context, DateTime, Effect, Layer, Result, Schema } from "effect";

import type { CrawledJob } from "#packages/job-scraper/schema";
import { type Job, type JobId, jobSchema } from "#packages/structured-job/schema";

import type { SubmittedPosting } from "../../schema";
import { crawledJobMetadata, crawledJobToJob } from "./crawled-job";
import { extractSalary } from "./salary";
import { JobConversionFailed } from "./schema";
import type * as JobSourcesSchema from "./schema";
import { documentToJob, submittedMetadata } from "./submitted";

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
  /**
   * Converts a submitted posting to a job with the ID `jobId`, fetched now; its salary as
   * {@link Interface.crawledToFetchedJob}'s.
   */
  readonly submittedToFetchedJob: (
    jobId: JobId,
    posting: SubmittedPosting,
  ) => Effect.Effect<JobSourcesSchema.FetchedJob, JobSourcesSchema.ConvertJobError>;
}

/** Job sources: converts crawled job pages and submitted postings to jobs; no database; expected failures in `./schema`. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/postings/JobSources",
) {}

/** The job with its stated salary, else one extracted from its Job Markdown. */
const withSalary = Effect.fnUntraced(function* (job: Job) {
  return job.salary === null ? { ...job, salary: yield* extractSalary(job) } : job;
});

/** Converts with the source modules; extracts salaries with `#lib/llm/effect-ai`. */
export const layer = Layer.succeed(
  Service,
  Service.of({
    crawledToFetchedJob: Effect.fn("crawledToFetchedJob")(function* (url, crawled) {
      const job = yield* withSalary(yield* crawledJobToJob(url, crawled));
      return { job, sourceMetadata: crawledJobMetadata(crawled) };
    }),
    submittedToFetchedJob: Effect.fn("submittedToFetchedJob")(function* (jobId, posting) {
      const encoded = documentToJob(jobId, posting, yield* DateTime.now);
      const parsed = Schema.decodeUnknownResult(jobSchema)(encoded);
      if (Result.isFailure(parsed)) {
        return yield* new JobConversionFailed({
          url: posting.metadata.url.href,
          reason: parsed.failure.message,
        });
      }
      return { job: yield* withSalary(parsed.success), sourceMetadata: submittedMetadata(posting) };
    }),
  }),
);
