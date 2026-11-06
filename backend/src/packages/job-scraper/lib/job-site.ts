import { Effect } from "effect";
import type { HttpClient } from "effect/http";

import {
  type CrawledJob,
  type JobPageError,
  type JobPageIdError,
  type JobSource,
  type SearchPage,
  type SearchPageError,
  UnsupportedJobSite,
} from "../schema";
import * as builtin from "./builtin";
import * as djinni from "./djinni";

/** A site module's operations; crawled jobs carry the site's source. */
interface JobSite {
  readonly source: JobSource;
  readonly jobPageId: (url: URL) => Effect.Effect<string, JobPageIdError>;
  readonly isSearchUrl: (url: URL) => boolean;
  readonly jobPageToMarkdown: (
    url: URL,
  ) => Effect.Effect<CrawledJob, JobPageError, HttpClient.HttpClient>;
  readonly readSearchPage: (
    pageUrl: URL,
  ) => Effect.Effect<SearchPage, SearchPageError, HttpClient.HttpClient>;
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

/** The site module that handles the URL's hostname, if any. */
export function findJobSite(url: URL): JobSite | undefined {
  switch (url.hostname) {
    case "djinni.co":
      return djinniSite;
    case "builtin.com":
    case "www.builtin.com":
      return builtinSite;
    default:
      return undefined;
  }
}

/** The site module that handles the URL's hostname. */
export function jobSite(url: URL): Effect.Effect<JobSite, UnsupportedJobSite> {
  const site = findJobSite(url);
  return site ? Effect.succeed(site) : Effect.fail(new UnsupportedJobSite({ url: url.href }));
}
