/**
 * Job scraper: reads one page of a supported job site (Djinni, Built In, Indeed) over HTTP: a job page as
 * Markdown with the site's own metadata, or one index page's links. Dispatches on the URL's
 * hostname. Expected HTTP and page failures are the errors in `./schema`; unexpected failures are
 * defects. URL-only questions (`jobPageId`, `identifyPage`, `isIndexUrl`, `jobSource`) are plain
 * functions here, not service methods.
 */
export * as JobScraper from "./service";

import { Context, Effect, Layer, Option } from "effect";
import { HttpClient } from "effect/http";

import { findJobSite, jobSite } from "./lib/job-site";
import type * as JobScraperSchema from "./schema";

export interface Interface {
  /** Fetches a job page and converts it to Markdown with the site's metadata. */
  readonly jobPageToMarkdown: (
    url: URL,
  ) => Effect.Effect<JobScraperSchema.CrawledJob, JobScraperSchema.JobPageError>;
  /** Fetches one index page: its links to job pages, other index pages and its next page. */
  readonly readIndexPage: (
    pageUrl: URL,
  ) => Effect.Effect<JobScraperSchema.IndexPage, JobScraperSchema.IndexPageError>;
}

/** Job pages and index pages of supported job sites. */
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
      readIndexPage: Effect.fn("JobScraper.readIndexPage")(function* (pageUrl) {
        const site = yield* jobSite(pageUrl);
        return yield* site.readIndexPage(pageUrl).pipe(withHttpClient);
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
 * Whether the URL is an index page of a supported site (Djinni: `djinni.co/jobs` or a path under
 * `/jobs/` that is not a job page, any query); reads only the URL.
 */
export function isIndexUrl(url: URL): boolean {
  return findJobSite(url)?.indexKey(url) !== undefined;
}

/**
 * The page a URL addresses, from the URL alone: a job page keyed by its job page ID, or an index
 * page by its canonical key (URL variants of one page share it); undefined when it is neither.
 */
export const identifyPage = Effect.fn("JobScraper.identifyPage")(function* (
  url: URL,
): Effect.fn.Return<JobScraperSchema.PageIdentity | undefined> {
  const site = findJobSite(url);
  if (!site) return undefined;
  const id = yield* Effect.option(site.jobPageId(url));
  if (Option.isSome(id)) return { kind: "job", key: id.value };
  const key = site.indexKey(url);
  return key === undefined ? undefined : { kind: "index", key };
});

/** The job source of a supported site's URL; reads only the URL. */
export function jobSource(url: URL): JobScraperSchema.JobSource | undefined {
  return findJobSite(url)?.source;
}
