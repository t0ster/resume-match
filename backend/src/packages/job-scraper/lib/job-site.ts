import { Effect } from "effect";
import type { HttpClient } from "effect/http";

import {
  type CrawledJob,
  type JobPageError,
  type JobPageIdError,
  type JobSource,
  type IndexPage,
  type IndexPageError,
  UnsupportedJobSite,
} from "../schema";
import * as builtin from "./builtin";
import * as djinni from "./djinni";
import * as indeed from "./indeed";

/** A site module's operations; crawled jobs carry the site's source. */
interface JobSite {
  readonly source: JobSource;
  readonly jobPageId: (url: URL) => Effect.Effect<string, JobPageIdError>;
  /**
   * The canonical key of an index page URL: URL variants of one index page share it; undefined
   * when the URL is not an index page.
   */
  readonly indexKey: (url: URL) => string | undefined;
  readonly jobPageToMarkdown: (
    url: URL,
  ) => Effect.Effect<CrawledJob, JobPageError, HttpClient.HttpClient>;
  readonly readIndexPage: (
    pageUrl: URL,
  ) => Effect.Effect<IndexPage, IndexPageError, HttpClient.HttpClient>;
}

const djinniSite: JobSite = {
  ...djinni,
  source: "djinni",
  jobPageToMarkdown: (url) =>
    Effect.map(djinni.jobPageToMarkdown(url), (page) => ({ source: "djinni", ...page })),
};

const builtinSite: JobSite = {
  ...builtin,
  source: "builtin",
  jobPageToMarkdown: (url) =>
    Effect.map(builtin.jobPageToMarkdown(url), (page) => ({ source: "builtin", ...page })),
};

const indeedSite: JobSite = {
  ...indeed,
  source: "indeed",
  jobPageToMarkdown: (url) =>
    Effect.map(indeed.jobPageToMarkdown(url), (page) => ({ source: "indeed", ...page })),
};

/** The site module that handles the URL's hostname, if any. */
export function findJobSite(url: URL): JobSite | undefined {
  switch (url.hostname) {
    case "djinni.co":
      return djinniSite;
    case "builtin.com":
    case "www.builtin.com":
      return builtinSite;
    default:
      return url.hostname === "indeed.com" || url.hostname.endsWith(".indeed.com")
        ? indeedSite
        : undefined;
  }
}

/** The site module that handles the URL's hostname. */
export function jobSite(url: URL): Effect.Effect<JobSite, UnsupportedJobSite> {
  const site = findJobSite(url);
  return site ? Effect.succeed(site) : Effect.fail(new UnsupportedJobSite({ url: url.href }));
}
