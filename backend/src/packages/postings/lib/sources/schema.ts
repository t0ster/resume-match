/** Side-effect-free job source contracts: fetched jobs and expected failures. */
import { Schema } from "effect";

import type { ModelError } from "#lib/llm";
import type { JobPageIdError } from "#packages/job-scraper/schema";
import type { Job } from "#packages/structured-job/schema";

/** A fetched job: the source-independent job and the source's own metadata, as published. */
export interface FetchedJob {
  readonly job: Job;
  /** The job source's own metadata (e.g. Djinni or Built In frontmatter), kept as-is in `jobs.meta`. */
  readonly sourceMetadata: Record<string, unknown>;
}

/** A fetched job page's document did not convert to a job, e.g. a field outside the job vocabulary. */
export class JobConversionFailed extends Schema.TaggedError<JobConversionFailed>()(
  "JobConversionFailed",
  { url: Schema.String, reason: Schema.String },
) {
  override get message() {
    return `Job conversion failed: ${this.reason}: ${this.url}`;
  }
}

/**
 * An extracted salary quote is blank or not an exact substring of the Job Markdown, or does not
 * contain the range's currency marker; another model call may succeed.
 */
export class SalaryEvidenceNotFound extends Schema.TaggedError<SalaryEvidenceNotFound>()(
  "SalaryEvidenceNotFound",
  { quote: Schema.String, currency: Schema.optional(Schema.String) },
) {
  override get message() {
    return this.currency === undefined
      ? "Salary quote not found in Job Markdown"
      : "Salary currency not found in its quote";
  }
}

/** Expected failures of identifying a job by URL: an unsupported site or not a job page. */
export type IdentifyJobError = JobPageIdError;

/** Expected failures of extracting a salary from Job Markdown. */
export type ExtractSalaryError = ModelError | SalaryEvidenceNotFound;

/**
 * Expected failures of converting a crawled job page to a job: converting its document, then, when
 * the source states no salary, extracting one.
 */
export type ConvertJobError = JobConversionFailed | ExtractSalaryError;

/** A search was read and lists no jobs. */
export class SearchFoundNoJobs extends Schema.TaggedError<SearchFoundNoJobs>()(
  "SearchFoundNoJobs",
  { url: Schema.String },
) {
  override get message() {
    return `Search found no jobs: ${this.url}`;
  }
}
