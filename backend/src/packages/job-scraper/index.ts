import { Effect } from "effect";

import type { MarkdownWithMeta } from "#lib/markdown";

import * as djinniModule from "./lib/djinni";
import {
  JobPageNotFound,
  JobPageUnavailable,
  JobPageUnreadable,
  NotAJobListUrl,
  NotAJobPageUrl,
  UnsupportedJobSite,
} from "./lib/errors";

export type { DjinniJobMeta } from "./lib/djinni";
export {
  JobPageNotFound,
  JobPageUnavailable,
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
  | JobPageUnreadable;

/** Fetches a job description web page and converts it to Markdown, dispatching on hostname to a site module. */
export function jobPageToMarkdown(url: URL): Effect.Effect<CrawledJob, JobPageError> {
  switch (url.hostname) {
    case "djinni.co":
      return djinniModule
        .jobPageToMarkdown(url)
        .pipe(Effect.map((page) => ({ source: "djinni" as const, ...page })));
    default:
      return Effect.fail(new UnsupportedJobSite({ url: url.href }));
  }
}
