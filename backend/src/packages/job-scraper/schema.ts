/**
 * Side-effect-free job scraper contracts: crawled job documents and expected failures. Source
 * metadata schemas are in `./djinni.schema` and `./builtin.schema`.
 * @packageDocumentation
 */
import { Schema } from "effect";

import type { MarkdownWithMeta } from "#lib/markdown";

import type { BuiltinJobMeta } from "./builtin.schema";
import type { DjinniJobMeta } from "./djinni.schema";

/** A crawled job page as Markdown, discriminated by `source`; metadata is in the source's own shape. */
export type CrawledJob =
  | ({ source: "djinni" } & MarkdownWithMeta<DjinniJobMeta>)
  | ({ source: "builtin" } & MarkdownWithMeta<BuiltinJobMeta>);

/** No site module handles the URL's hostname. */
export class UnsupportedJobSite extends Schema.TaggedError<UnsupportedJobSite>()(
  "UnsupportedJobSite",
  { url: Schema.String },
) {
  override get message() {
    return `Unsupported job site: ${this.url}`;
  }
}

/** The URL is on a supported site but does not address a job page. */
export class NotAJobPageUrl extends Schema.TaggedError<NotAJobPageUrl>()("NotAJobPageUrl", {
  url: Schema.String,
}) {
  override get message() {
    return `Not a job page URL: ${this.url}`;
  }
}

/** The URL is on a supported site but does not address a job list. */
export class NotAJobListUrl extends Schema.TaggedError<NotAJobListUrl>()("NotAJobListUrl", {
  url: Schema.String,
}) {
  override get message() {
    return `Not a job list URL: ${this.url}`;
  }
}

/** The site answered that the page does not exist (404) or was removed (410). */
export class JobPageNotFound extends Schema.TaggedError<JobPageNotFound>()("JobPageNotFound", {
  url: Schema.String,
  status: Schema.Number,
}) {
  override get message() {
    return `Job page not found: ${this.status} ${this.url}`;
  }
}

/** A temporary fetch failure: network error, timeout, or transient error status. */
export class JobPageUnavailable extends Schema.TaggedError<JobPageUnavailable>()(
  "JobPageUnavailable",
  {
    url: Schema.String,
    status: Schema.optional(Schema.Number),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message() {
    return `Job page unavailable: ${this.status ?? "no response"} ${this.url}`;
  }
}

/** The site rejected the page request; retrying cannot resolve the rejection. */
export class JobPageRequestRejected extends Schema.TaggedError<JobPageRequestRejected>()(
  "JobPageRequestRejected",
  {
    url: Schema.String,
    status: Schema.Number,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message() {
    return `Job page request rejected: ${this.status} ${this.url}`;
  }
}

/** The page was fetched, but its content is missing or not recognized, e.g. after a site change. */
export class JobPageUnreadable extends Schema.TaggedError<JobPageUnreadable>()(
  "JobPageUnreadable",
  { url: Schema.String, reason: Schema.String },
) {
  override get message() {
    return `Job page unreadable: ${this.reason}: ${this.url}`;
  }
}

/** Expected failures of identifying a job page URL without fetching it. */
export type JobPageIdError = UnsupportedJobSite | NotAJobPageUrl;

/** Expected failures of fetching and reading a job page. */
export type JobPageError =
  | JobPageIdError
  | JobPageNotFound
  | JobPageUnavailable
  | JobPageRequestRejected
  | JobPageUnreadable;

/** Expected failures of collecting the job page URLs of a job list. */
export type JobListError =
  | UnsupportedJobSite
  | NotAJobListUrl
  | JobPageNotFound
  | JobPageUnavailable
  | JobPageRequestRejected
  | JobPageUnreadable;
