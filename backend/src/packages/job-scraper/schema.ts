/**
 * Side-effect-free job scraper contracts: crawled job documents, index pages and expected
 * failures. Source metadata schemas are in `./djinni.schema`, `./builtin.schema` and `./indeed.schema`.
 * @packageDocumentation
 */
import { Schema } from "effect";

import { builtinJobMetaSchema } from "./builtin.schema";
import { djinniJobMetaSchema } from "./djinni.schema";
import { indeedJobMetaSchema } from "./indeed.schema";

/** A job source: the site a job page or index page belongs to; prefixes its job IDs. */
export const jobSourceSchema = Schema.Literals(["djinni", "builtin", "indeed"]);

/** A job source: the site a job page or index page belongs to. */
export type JobSource = typeof jobSourceSchema.Type;

/** A crawled job page as Markdown, discriminated by `source`; metadata is in the source's own shape. */
export const crawledJobSchema = Schema.Union([
  Schema.Struct({
    source: Schema.Literal("djinni"),
    metadata: djinniJobMetaSchema,
    markdown: Schema.String,
  }),
  Schema.Struct({
    source: Schema.Literal("builtin"),
    metadata: builtinJobMetaSchema,
    markdown: Schema.String,
  }),
  Schema.Struct({
    source: Schema.Literal("indeed"),
    metadata: indeedJobMetaSchema,
    markdown: Schema.String,
  }),
]);

/** A crawled job page as Markdown, discriminated by `source`. */
export type CrawledJob = typeof crawledJobSchema.Type;

/** Every job source has exactly one crawled job shape. */
type SameMembers<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
true satisfies SameMembers<CrawledJob["source"], JobSource>;

/**
 * One read index page: the distinct links it yields, in page order: job pages (query removed),
 * other index pages and its next page.
 */
export const indexPageSchema = Schema.Struct({
  links: Schema.Array(Schema.URLFromString),
});

/** One read index page. */
export type IndexPage = typeof indexPageSchema.Type;

/** What a URL addresses: a job page keyed by its job page ID, or an index page by its canonical key. */
export type PageIdentity = { kind: "job"; key: string } | { kind: "index"; key: string };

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

/** The URL is on a supported site but is not an index page. */
export class NotAnIndexUrl extends Schema.TaggedError<NotAnIndexUrl>()("NotAnIndexUrl", {
  url: Schema.String,
}) {
  override get message() {
    return `Not an index page URL: ${this.url}`;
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

/**
 * Expected failures of reading one index page. A page with Djinni's "No jobs found" notice reads
 * as no links; any other page without a job list is `JobPageUnreadable`.
 */
export type IndexPageError =
  | UnsupportedJobSite
  | NotAnIndexUrl
  | JobPageNotFound
  | JobPageUnavailable
  | JobPageRequestRejected
  | JobPageUnreadable;
