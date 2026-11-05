/**
 * Restate contracts of postings: finding or fetching jobs by URL. Schemas and declared failures
 * only; `./restate.handlers` implements them.
 *
 * {@link JobFetching} runs one durable step per invocation, so its retries never interrupt another
 * step; job-list's import batches call it.
 *
 * Database failures are defects, which Restate retries; declared failures are final.
 */
export * as PostingsRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema } from "effect";

import { ModelOutputInvalid, ModelRefused, ModelRequestRejected, ModelUnavailable } from "#lib/llm";
import {
  JobPageNotFound,
  JobPageRequestRejected,
  JobPageUnavailable,
  JobPageUnreadable,
  NotAJobPageUrl,
  UnsupportedJobSite,
} from "#packages/job-scraper/schema";

import { JobConversionFailed, SalaryEvidenceNotFound } from "./lib/sources/schema";
import { importUrlSchema, storedPostingSchema } from "./schema";

/** Failures of finding or fetching a job by URL. */
export const findJobError = Schema.Union([
  UnsupportedJobSite,
  NotAJobPageUrl,
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
  JobConversionFailed,
  ModelUnavailable,
  ModelRequestRejected,
  ModelOutputInvalid,
  ModelRefused,
  SalaryEvidenceNotFound,
]);

/** Failures of finding or fetching a job by URL. */
export type FindJobError = typeof findJobError.Type;

/** Finds stored jobs by URL and fetches absent ones. */
export const JobFetching = Restate.service(
  "JobFetching",
  {
    /** The stored posting at the URL; fetches and stores the job only when it is not stored. */
    findOrFetchJob: Restate.handler({
      input: importUrlSchema,
      success: storedPostingSchema,
      error: findJobError,
    }),
  },
  { ingressPrivate: true },
);
