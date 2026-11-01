import { Effect } from "effect";

import * as djinniModule from "./lib/djinni";
import {
  type CrawledJob,
  type JobPageError,
  type JobPageIdError,
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
  NotAJobListUrl,
  NotAJobPageUrl,
  UnsupportedJobSite,
} from "./schema";

export type { CrawledJob, DjinniJobMeta, JobPageError, JobPageIdError } from "./schema";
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

/** Fetches a job page and converts it to Markdown, dispatching on hostname to a site module. */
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
