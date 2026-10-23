import { Effect } from "effect";

import type { MarkdownWithMeta } from "#lib/markdown";

import * as djinniModule from "./lib/djinni";
import {
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
  NotAJobListUrl,
  NotAJobPageUrl,
  UnsupportedJobSite,
} from "./lib/errors";

export type { DjinniJobMeta } from "./lib/djinni";
export {
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
  NotAJobListUrl,
  NotAJobPageUrl,
  UnsupportedJobSite,
};

/** Djinni-specific operations. */
export const djinni = {
  listJobUrls: djinniModule.listJobUrls,
};

/** A crawled job description, discriminated by `source`; metadata is in the source's own shape. */
export type CrawledJob = { source: "djinni" } & MarkdownWithMeta<djinniModule.DjinniJobMeta>;

/** Expected failures of fetching and reading a job page. */
export type JobPageError =
  | UnsupportedJobSite
  | NotAJobPageUrl
  | JobPageNotFound
  | JobPageUnavailable
  | JobPageRequestRejected
  | JobPageUnreadable;

/** Expected failures of identifying a job page URL without fetching it. */
export type JobPageIdError = UnsupportedJobSite | NotAJobPageUrl;

/**
 * The stable ID of the job a job page URL addresses, as its fetched document's `metadata.id`;
 * URL variants of one job page share it. Reads only the URL: no network access.
 */
export const jobPageId = Effect.fn("JobScraper.jobPageId")(function* (
  url: URL,
): Effect.fn.Return<string, JobPageIdError> {
  const { site } = yield* jobSite(url);
  return yield* site.jobPageId(url);
});

/** Fetches a job description web page and converts it to Markdown, dispatching on hostname to a site module. */
export const jobPageToMarkdown = Effect.fn("JobScraper.jobPageToMarkdown")(function* (
  url: URL,
): Effect.fn.Return<CrawledJob, JobPageError> {
  const { source, site } = yield* jobSite(url);
  return { source, ...(yield* site.jobPageToMarkdown(url)) };
});

/** The site module that handles the URL's hostname, and the job source it produces documents of. */
function jobSite(url: URL) {
  return url.hostname === "djinni.co"
    ? Effect.succeed({ source: "djinni" as const, site: djinniModule })
    : Effect.fail(new UnsupportedJobSite({ url: url.href }));
}
