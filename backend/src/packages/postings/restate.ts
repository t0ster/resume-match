/**
 * Restate contracts of postings: finding or fetching jobs by URL and reading index pages. Schemas and
 * declared failures only; `./restate.handlers` implements them.
 *
 * Every request to a job site goes through {@link SiteFetch}, which holds a durable per-source
 * semaphore permit, so at most `permitsPerSite` (`./restate.handlers`) run at once per job source,
 * across all callers. pipeline's imports call {@link JobFetching}.
 *
 * Database failures are defects: a step retries them, then the invocation fails; declared failures
 * are final.
 */
export * as PostingsRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema } from "effect";

import {
  ModelOutputInvalid,
  ModelRateLimited,
  ModelRefused,
  ModelRequestRejected,
  ModelUnavailable,
} from "#lib/llm/errors";
import {
  crawledJobSchema,
  JobPageNotFound,
  JobPageRequestRejected,
  JobPageUnavailable,
  JobPageUnreadable,
  NotAJobPageUrl,
  NotAnIndexUrl,
  indexPageSchema,
  UnsupportedJobSite,
} from "#packages/job-scraper/schema";

import { JobConversionFailed, SalaryEvidenceNotFound } from "./lib/sources/schema";
import { importUrlSchema, storedPostingSchema, submittedPostingSchema } from "./schema";

/** Failures of converting a job and storing it: its conversion, then its salary extraction. */
export const storeJobError = Schema.Union([
  JobConversionFailed,
  ModelUnavailable,
  ModelRateLimited,
  ModelRequestRejected,
  ModelOutputInvalid,
  ModelRefused,
  SalaryEvidenceNotFound,
]);

/** Failures of converting a job and storing it. */
export type StoreJobError = typeof storeJobError.Type;

/** Failures of finding or fetching a job by URL. */
export const findJobError = Schema.Union([
  UnsupportedJobSite,
  NotAJobPageUrl,
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
  ...storeJobError.members,
]);

/** Failures of finding or fetching a job by URL. */
export type FindJobError = typeof findJobError.Type;

/** Failures of reading one index page. */
export const readIndexPageError = Schema.Union([
  UnsupportedJobSite,
  NotAnIndexUrl,
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
]);

/** Failures of reading one index page. */
export type ReadIndexPageError = typeof readIndexPageError.Type;

/** Finds stored jobs by URL, fetches absent ones, and reads index pages. */
export const JobFetching = Restate.service(
  "JobFetching",
  {
    /**
     * The stored posting at the URL; fetches and stores the job only when it is not stored. A
     * stored job is found without a site request.
     */
    findOrFetchJob: Restate.handler({
      input: importUrlSchema,
      success: storedPostingSchema,
      error: findJobError,
    }),
    /**
     * The stored posting of a submitted posting (see `Postings.submittedJobId`); converts and
     * stores it only when no job with its ID is stored, so the first submission's Job Markdown
     * wins. A posting on a supported job site is a defect.
     */
    storeSubmittedPosting: Restate.handler({
      input: submittedPostingSchema,
      success: storedPostingSchema,
      error: storeJobError,
    }),
    /** One index page's links: job pages, other index pages and its next page. */
    readIndexPage: Restate.handler({
      input: importUrlSchema,
      success: indexPageSchema,
      error: readIndexPageError,
    }),
  },
  { ingressPrivate: true },
);

/**
 * One request to a job site. Each handler holds a permit of its job source's semaphore for the
 * HTTP read only, so a site sees a bounded number of concurrent requests.
 */
export const SiteFetch = Restate.service(
  "SiteFetch",
  {
    /** Fetches and reads a job page. */
    crawlJobPage: Restate.handler({
      input: importUrlSchema,
      success: crawledJobSchema,
      error: Schema.Union([
        UnsupportedJobSite,
        NotAJobPageUrl,
        JobPageNotFound,
        JobPageUnavailable,
        JobPageRequestRejected,
        JobPageUnreadable,
      ]),
    }),
    /** Fetches and reads one index page. */
    readIndexPage: Restate.handler({
      input: importUrlSchema,
      success: indexPageSchema,
      error: readIndexPageError,
    }),
  },
  { ingressPrivate: true },
);
