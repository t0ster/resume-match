/**
 * Restate contracts of the job catalog: finding or fetching jobs by URL, and re-sending
 * `JobChanged`. Schemas and declared failures only; `./restate.handlers` implements them.
 *
 * {@link JobFetching} runs one durable step per invocation, so its retries never interrupt another
 * step; job search's import batches call it.
 *
 * Database failures are defects, which Restate retries; declared failures are final.
 */
export * as JobCatalogRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema } from "effect";

import {
  JobPageNotFound,
  JobPageRequestRejected,
  JobPageUnavailable,
  JobPageUnreadable,
  NotAJobPageUrl,
  UnsupportedJobSite,
} from "#packages/job-scraper/schema";
import { jobIdSchema } from "#packages/structured-job/schema";

import { JobConversionFailed } from "./lib/sources/schema";
import { importUrlSchema } from "./schema";

/** Failures of finding or fetching a job by URL. */
export const findJobError = Schema.Union([
  UnsupportedJobSite,
  NotAJobPageUrl,
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
  JobConversionFailed,
]);

/** Failures of finding or fetching a job by URL. */
export type FindJobError = typeof findJobError.Type;

/** Finds stored jobs by URL and fetches absent ones. */
export const JobFetching = Restate.service(
  "JobFetching",
  {
    /** The ID of the job at the URL; fetches and stores the job only when it is not stored. */
    findOrFetchJob: Restate.handler({
      input: importUrlSchema,
      success: jobIdSchema,
      error: findJobError,
    }),
  },
  { ingressPrivate: true },
);

/** Operators' recovery of the job catalog's events. */
export const JobCatalogBackfill = Restate.service("JobCatalogBackfill", {
  /**
   * Sends every stored job's current `JobChanged`, by job ID in batches, so the listener's read
   * models catch up. Repeating it is harmless.
   */
  backfillJobChanges: Restate.handler({
    input: Schema.Void,
    success: Schema.Struct({ jobs: Schema.Number }),
  }),
});
