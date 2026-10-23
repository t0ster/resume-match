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

/** Fetches a job description web page and converts it to Markdown, dispatching on hostname to a site module. */
export const jobPageToMarkdown = Effect.fn("JobScraper.jobPageToMarkdown")(function* (
  url: URL,
): Effect.fn.Return<CrawledJob, JobPageError> {
  switch (url.hostname) {
    case "djinni.co":
      return { source: "djinni" as const, ...(yield* djinniModule.jobPageToMarkdown(url)) };
    default:
      return yield* Effect.fail(new UnsupportedJobSite({ url: url.href }));
  }
});
