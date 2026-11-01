/**
 * Job scraper: reads job pages and job lists of supported job sites (Djinni) over HTTP and converts
 * pages to Markdown with the site's own metadata. Dispatches on the URL's hostname. Expected HTTP
 * and page failures are the errors in `./schema`; unexpected failures are defects. A job page's ID
 * comes from its URL alone: the package's plain `jobPageId`, not a service method.
 */
export * as JobScraper from "./service";

import { Context, type Effect, type Layer } from "effect";
import type { HttpClient } from "effect/http";

import type * as JobScraperSchema from "./schema";

export interface Interface {
  /** Fetches a job page and converts it to Markdown with the site's metadata. */
  readonly jobPageToMarkdown: (
    url: URL,
  ) => Effect.Effect<JobScraperSchema.CrawledJob, JobScraperSchema.JobPageError>;
  /** The job page URLs of a job list or search, following pagination to the last page. */
  readonly listJobUrls: (
    listUrl: URL,
  ) => Effect.Effect<ReadonlyArray<URL>, JobScraperSchema.JobListError>;
}

/** Job pages and job lists of supported job sites. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-scraper/JobScraper",
) {}

// TODO(#20): implement over `./lib/djinni`.
export declare const layer: Layer.Layer<Service, never, HttpClient.HttpClient>;
