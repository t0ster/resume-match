import { Effect } from "effect";
import type { HttpClient } from "effect/http";

import {
  type CrawledJob,
  type JobListError,
  type JobPageError,
  type JobPageIdError,
  UnsupportedJobSite,
} from "../schema";
import * as builtin from "./builtin";
import * as djinni from "./djinni";

/** A site module's operations; crawled jobs carry the site's source. */
interface JobSite {
  readonly jobPageId: (url: URL) => Effect.Effect<string, JobPageIdError>;
  readonly jobPageToMarkdown: (
    url: URL,
  ) => Effect.Effect<CrawledJob, JobPageError, HttpClient.HttpClient>;
  readonly listJobUrls: (
    listUrl: URL,
  ) => Effect.Effect<ReadonlyArray<URL>, JobListError, HttpClient.HttpClient>;
}

const djinniSite: JobSite = {
  ...djinni,
  jobPageToMarkdown: (url) =>
    Effect.map(djinni.jobPageToMarkdown(url), (page) => ({ source: "djinni", ...page })),
};

const builtinSite: JobSite = {
  ...builtin,
  jobPageToMarkdown: (url) =>
    Effect.map(builtin.jobPageToMarkdown(url), (page) => ({ source: "builtin", ...page })),
};

/** The site module that handles the URL's hostname. */
export function jobSite(url: URL): Effect.Effect<JobSite, UnsupportedJobSite> {
  switch (url.hostname) {
    case "djinni.co":
      return Effect.succeed(djinniSite);
    case "builtin.com":
    case "www.builtin.com":
      return Effect.succeed(builtinSite);
    default:
      return Effect.fail(new UnsupportedJobSite({ url: url.href }));
  }
}
