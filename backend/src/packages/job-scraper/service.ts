/**
 * Job scraper: reads one page of a supported job site (Djinni, Built In, Indeed) over HTTP: a job page as
 * Markdown with the site's own metadata, or one search page. Dispatches on the URL's hostname.
 * Expected HTTP and page failures are the errors in `./schema`; unexpected failures are defects.
 * URL-only questions (`jobPageId`, `isSearchUrl`, `jobSource`) are plain functions here, not
 * service methods.
 */
export * as JobScraper from "./service";

import { Context, Effect, Layer } from "effect";
import { HttpClient } from "effect/http";

import { findJobSite, jobSite } from "./lib/job-site";
import type * as JobScraperSchema from "./schema";

export interface Interface {
  /** Fetches a job page and converts it to Markdown with the site's metadata. */
  readonly jobPageToMarkdown: (
    url: URL,
  ) => Effect.Effect<JobScraperSchema.CrawledJob, JobScraperSchema.JobPageError>;
  /** Fetches one search page: its job page URLs and the next page's URL. */
  readonly readSearchPage: (
    pageUrl: URL,
  ) => Effect.Effect<JobScraperSchema.SearchPage, JobScraperSchema.SearchPageError>;
}

/** Job pages and search pages of supported job sites. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-scraper/JobScraper",
) {}

/** Dispatches on the URL's hostname to a site module; site requests use the layer's HTTP client. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const httpClient = yield* HttpClient.HttpClient;
    const withHttpClient = Effect.provideService(HttpClient.HttpClient, httpClient);

    return Service.of({
      jobPageToMarkdown: Effect.fn("JobScraper.jobPageToMarkdown")(function* (url) {
        const site = yield* jobSite(url);
        return yield* site.jobPageToMarkdown(url).pipe(withHttpClient);
      }),
      readSearchPage: Effect.fn("JobScraper.readSearchPage")(function* (pageUrl) {
        const site = yield* jobSite(pageUrl);
        return yield* site.readSearchPage(pageUrl).pipe(withHttpClient);
      }),
    });
  }),
);

/**
 * The stable ID of the job a job page URL addresses, as its crawled document's `metadata.id`;
 * URL variants of one job page share it. Reads only the URL: no network access.
 */
export const jobPageId = Effect.fn("JobScraper.jobPageId")(function* (
  url: URL,
): Effect.fn.Return<string, JobScraperSchema.JobPageIdError> {
  const site = yield* jobSite(url);
  return yield* site.jobPageId(url);
});

/**
 * Whether the URL is a search of a supported site (Djinni: `djinni.co/jobs` or a path under
 * `/jobs/` that is not a job page, any query); reads only the URL.
 */
export function isSearchUrl(url: URL): boolean {
  return findJobSite(url)?.isSearchUrl(url) ?? false;
}

/** The job source of a supported site's URL; reads only the URL. */
export function jobSource(url: URL): JobScraperSchema.JobSource | undefined {
  return findJobSite(url)?.source;
}
