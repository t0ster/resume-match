/**
 * Restate contracts of postings: finding or fetching jobs by URL and reading searches. Schemas and
 * declared failures only; `./restate.handlers` implements them.
 *
 * Every request to a job site goes through {@link SiteFetchSlot}, so at most two run at once per
 * job source, across all callers. pipeline's import batches call {@link JobFetching}.
 *
 * Database failures are defects: a step retries them, then the invocation fails; declared failures
 * are final.
 */
export * as PostingsRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema } from "effect";

import { ModelOutputInvalid, ModelRefused, ModelRequestRejected, ModelUnavailable } from "#lib/llm";
import {
  crawledJobSchema,
  JobPageNotFound,
  JobPageRequestRejected,
  JobPageUnavailable,
  JobPageUnreadable,
  NotAJobPageUrl,
  NotASearchUrl,
  searchPageSchema,
  UnsupportedJobSite,
} from "#packages/job-scraper/schema";

import {
  JobConversionFailed,
  SalaryEvidenceNotFound,
  SearchFoundNoJobs,
} from "./lib/sources/schema";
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

/** Failures of reading a whole search. */
export const searchJobUrlsError = Schema.Union([
  UnsupportedJobSite,
  NotASearchUrl,
  SearchFoundNoJobs,
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
]);

/** Failures of reading a whole search. */
export type SearchJobUrlsError = typeof searchJobUrlsError.Type;

/** Finds stored jobs by URL, fetches absent ones, and reads searches. */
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
     * A search's job page URLs, deduplicated, in page order: every page from the submitted one to
     * the last, one durable step per page. Fails `SearchFoundNoJobs` when it lists none.
     */
    searchJobUrls: Restate.handler({
      input: importUrlSchema,
      success: Schema.Array(importUrlSchema),
      error: searchJobUrlsError,
    }),
  },
  { ingressPrivate: true },
);

/**
 * One concurrent request to a job site. Keyed `<source>:<n>`, n ∈ {0, 1}, chosen by URL hash;
 * handlers are exclusive, so a key runs one request at a time. Holds only the HTTP read.
 */
export const SiteFetchSlot = Restate.object(
  "SiteFetchSlot",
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
    /** Fetches and reads one search page. */
    readSearchPage: Restate.handler({
      input: importUrlSchema,
      success: searchPageSchema,
      error: Schema.Union([
        UnsupportedJobSite,
        NotASearchUrl,
        JobPageNotFound,
        JobPageUnavailable,
        JobPageRequestRejected,
        JobPageUnreadable,
      ]),
    }),
  },
  { ingressPrivate: true },
);
