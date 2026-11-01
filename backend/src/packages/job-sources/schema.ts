/**
 * Side-effect-free job source contracts: fetched jobs and expected failures.
 * @packageDocumentation
 */
import { Schema } from "effect";

import type { JobPageError, JobPageIdError } from "#packages/job-scraper/schema";
import type { Job } from "#packages/structured-job/schema";

/** A fetched job: the source-independent job and the source's own metadata, as published. */
export interface FetchedJob {
  readonly job: Job;
  /** The job source's own metadata (e.g. Djinni frontmatter), kept as-is in `jobs.meta`. */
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

/** Expected failures of identifying a job by URL: an unsupported site or not a job page. */
export type IdentifyJobError = JobPageIdError;

/** Expected failures of fetching a job: reading its page, then converting it to a job. */
export type FetchJobError = JobPageError | JobConversionFailed;
