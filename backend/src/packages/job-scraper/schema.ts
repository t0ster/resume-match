/**
 * Side-effect-free job scraper contracts: crawled job documents and expected failures.
 * @packageDocumentation
 */
import { Schema } from "effect";

import type { MarkdownWithMeta } from "#lib/markdown";

/** schema.org JobPosting `employmentType` values, as published in the page's JSON-LD. */
export const employmentTypeSchema = Schema.Literals([
  "FULL_TIME",
  "PART_TIME",
  "CONTRACTOR",
  "TEMPORARY",
  "INTERN",
  "VOLUNTEER",
  "PER_DIEM",
  "OTHER",
]);

/** schema.org `unitText` values for salary periods, as published in the page's JSON-LD. */
export const salaryPeriodSchema = Schema.Literals(["HOUR", "DAY", "WEEK", "MONTH", "YEAR"]);

/**
 * Published salary range (`consideredMax`: "Considering up to"), or, when unpublished, Djinni's
 * level relative to other Djinni jobs (1 below average … 4 top range).
 */
const djinniSalarySchema = Schema.Union([
  Schema.Struct({
    min: Schema.Number,
    max: Schema.Number,
    consideredMax: Schema.optional(Schema.Number),
    currency: Schema.String,
    period: salaryPeriodSchema,
  }),
  Schema.Struct({ level: Schema.Literals([1, 2, 3, 4]), maxLevel: Schema.Literal(4) }),
]);

/** Djinni salary inferred from `djinniSalarySchema`. */
export type DjinniSalary = typeof djinniSalarySchema.Type;

/** Work arrangement as Djinni publishes it; job sources normalize it to job `locationTypes`. */
const locationTypeSchema = Schema.Literals(["TELECOMMUTE", "ONSITE", "HYBRID"]);

/** Location type inferred from `locationTypeSchema`. */
export type LocationType = typeof locationTypeSchema.Type;

/** CEFR level, or native speaker, as Djinni publishes it. */
const languageLevelSchema = Schema.Literals(["A1", "A2", "B1", "B2", "C1", "C2", "NATIVE"]);

/** Language level inferred from `languageLevelSchema`. */
export type LanguageLevel = typeof languageLevelSchema.Type;

/** Company type as Djinni publishes it. */
const companyTypeSchema = Schema.Literals([
  "PRODUCT",
  "OUTSOURCE",
  "OUTSTAFF",
  "MIXED",
  "STARTUP",
  "AGENCY",
  "IN_HOUSE",
  "PUBLIC_SECTOR",
]);

/** Company type inferred from `companyTypeSchema`. */
export type CompanyType = typeof companyTypeSchema.Type;

/** YAML frontmatter of a Djinni job page. */
export const djinniJobMetaSchema = Schema.Struct({
  /** Stable source listing ID, independent of the URL slug, e.g. "djinni:853571". */
  id: Schema.String,
  source: Schema.Literal("djinni"),
  url: Schema.String,
  title: Schema.String,
  /** Posting was inactive at fetch time; absent in older crawled documents. */
  offline: Schema.optional(Schema.Boolean),
  company: Schema.String,
  companyProfileUrl: Schema.optional(Schema.String),
  companyWebsite: Schema.optional(Schema.String),
  salary: Schema.optional(djinniSalarySchema),
  employmentType: Schema.optional(employmentTypeSchema),
  locationTypes: Schema.optional(Schema.Array(locationTypeSchema)),
  /** Where candidates are considered: ISO 3166-1 alpha-2 codes, or "EUROPE", "EU", "WORLDWIDE". */
  candidateCountries: Schema.optional(Schema.Array(Schema.String)),
  /** Office locations: ISO 3166-1 alpha-2 country and cities, e.g. { country: "UA", cities: ["Lviv"] }. */
  offices: Schema.optional(
    Schema.Array(Schema.Struct({ country: Schema.String, cities: Schema.Array(Schema.String) })),
  ),
  /** Required level per ISO 639-1 code, e.g. { en: "B2", uk: "NATIVE" }. */
  languages: Schema.optional(Schema.Record(Schema.String, languageLevelSchema)),
  experienceMonths: Schema.optional(Schema.Number),
  /** Less experience the employer still considers ("Considering with 3 years"); 0 = no experience. */
  consideredExperienceMonths: Schema.optional(Schema.Number),
  /** Djinni specializations, e.g. ["Fullstack", "Node.js"]; the first matches `category`. */
  specializations: Schema.optional(Schema.Array(Schema.String)),
  /** Required experience in months per skill, e.g. { "C#": 60 }. */
  skillExperienceMonths: Schema.optional(Schema.Record(Schema.String, Schema.Number)),
  /** Required skills without a stated duration. */
  requiredSkills: Schema.optional(Schema.Array(Schema.String)),
  /** Required experience in months per domain, e.g. { Fintech: 48 }. */
  domainExperienceMonths: Schema.optional(Schema.Record(Schema.String, Schema.Number)),
  companyType: Schema.optional(companyTypeSchema),
  testTask: Schema.optional(Schema.Literal(true)),
  category: Schema.optional(Schema.String),
  industry: Schema.optional(Schema.String),
  /** UTC; fetch time when an offline page omits its JobPosting JSON-LD. */
  datePosted: Schema.String,
  /** When the crawler last fetched the job page, UTC, e.g. "2026-10-16T01:31:32Z". */
  lastFetchedAt: Schema.String,
});

/** Djinni job page frontmatter inferred from `djinniJobMetaSchema`. */
export type DjinniJobMeta = typeof djinniJobMetaSchema.Type;

/** A crawled job page as Markdown, discriminated by `source`; metadata is in the source's own shape. */
export type CrawledJob = { source: "djinni" } & MarkdownWithMeta<DjinniJobMeta>;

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
