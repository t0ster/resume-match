/**
 * Side-effect-free job contracts, shared by job sources, storage, matching and HTTP clients.
 * @packageDocumentation
 */
import { Schema } from "effect";

/** Salary periods: schema.org `unitText` values in snake_case. */
export const salaryPeriodSchema = Schema.Literals(["hour", "day", "week", "month", "year"]);

/** The period a salary is paid for. */
export type SalaryPeriod = typeof salaryPeriodSchema.Type;

/**
 * One salary range: `location` as written in the posting; `currency` an ISO 4217 code, absent
 * when unknown; `consideredMax`: the employer still considers up to this.
 */
export const salaryRangeSchema = Schema.Struct({
  location: Schema.optional(Schema.String),
  min: Schema.Finite,
  max: Schema.Finite,
  currency: Schema.optional(Schema.String),
  period: salaryPeriodSchema,
  consideredMax: Schema.optional(Schema.Number),
});

/** One salary range, e.g. one location's. */
export type SalaryRange = typeof salaryRangeSchema.Type;

/**
 * Salary: published ranges, one per location or role variant, or, when unpublished, the source's
 * level relative to its other jobs (e.g. Djinni: 1 below average … 4 top range).
 */
export const jobSalarySchema = Schema.Union([
  Schema.NonEmptyArray(salaryRangeSchema),
  Schema.Struct({ level: Schema.Number, maxLevel: Schema.Number }),
]);

/** A job's salary: published ranges, or the source's relative level. */
export type JobSalary = typeof jobSalarySchema.Type;

/**
 * Stable source-supplied job ID, e.g. "djinni:853571", decoded from `jobPageId` by `identifyJob`;
 * a submitted posting's is "submitted:<site>:<id>" (see `Postings.submittedJobId`).
 */
export const jobIdSchema = Schema.NonEmptyString.pipe(Schema.brand("JobId"));

/** Stable source-supplied job ID. */
export type JobId = typeof jobIdSchema.Type;

/** Criterion ID: a UUID generated at extraction, stable across matches of the job. */
export const criterionIdSchema = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("CriterionId"),
);

/** Identifies one criterion within its structured job. */
export type CriterionId = typeof criterionIdSchema.Type;

/** One job requirement, independently assessable against a candidate. */
export const jobCriterionSchema = Schema.Struct({
  id: criterionIdSchema,
  /** One specific requirement, e.g. "4+ years of full-stack development". */
  description: Schema.String,
  importance: Schema.Literals(["required", "preferred"]),
  /** Keys into `StructuredJob.evidence`. */
  evidenceIds: Schema.Array(Schema.String),
});

/** One job requirement with its importance and evidence. */
export type JobCriterion = typeof jobCriterionSchema.Type;

/** Requirements of one job: criterions and the job quotes they rest on. */
export const structuredJobSchema = Schema.Struct({
  criterions: Schema.Array(jobCriterionSchema),
  /** Exact job Markdown substrings by evidence ID; criterions may share a quote. */
  evidence: Schema.Record(Schema.String, Schema.Struct({ quote: Schema.String })),
});

/** A job's criterions and the Job Markdown quotes they rest on. */
export type StructuredJob = typeof structuredJobSchema.Type;

/** An extracted evidence quote is blank or not an exact substring of the Job Markdown. */
export class StructuredJobEvidenceNotFound extends Schema.TaggedError<StructuredJobEvidenceNotFound>()(
  "StructuredJobEvidenceNotFound",
  { quote: Schema.String },
) {
  override get message() {
    return "Structured job evidence not found in Job Markdown";
  }
}

/** ISO 3166-1 alpha-2 country code, e.g. "UA"; shared with profiles. */
export const countryCodeSchema = Schema.String.check(Schema.isPattern(/^[A-Z]{2}$/));

/** Regions a job may consider candidates from, besides single countries. */
export const candidateRegionSchema = Schema.Literals(["EUROPE", "EU", "WORLDWIDE"]);

/** EU member states. */
const euCountries = new Set(
  "AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK".split(" "),
);

/** European countries: the EU's and the rest of geographic Europe's. */
const europeCountries = new Set([
  ...euCountries,
  ..."AD AL AX BA BY CH FO GB GG GI IM IS JE LI MC MD ME MK NO RS RU SJ SM UA VA XK".split(" "),
]);

/**
 * The `candidateCountries` values that consider candidates living anywhere in `place`, a country
 * or a candidate region: the place, "WORLDWIDE", and "EU" or "EUROPE" when it is in them.
 */
export function candidateCountriesFor(place: string) {
  return [
    place,
    "WORLDWIDE",
    ...(euCountries.has(place) ? ["EU"] : []),
    ...(place === "EU" || europeCountries.has(place) ? ["EUROPE"] : []),
  ];
}

/** schema.org JobPosting `employmentType`, snake_case; shared with profile preferences. */
export const employmentTypeSchema = Schema.Literals([
  "full_time",
  "part_time",
  "contractor",
  "temporary",
  "intern",
  "volunteer",
  "per_diem",
  "other",
]);

/** Work arrangement; "telecommute" is remote; shared with profile preferences. */
export const locationTypeSchema = Schema.Literals(["telecommute", "onsite", "hybrid"]);

/**
 * Parses a source-independent job: posting facts and Job Markdown. Each job source converts its own vocabulary to these; source-specific fields
 * stay with the source. Enum values are snake_case (schema.org `employmentType`); ISO codes stay as
 * published. Vocabularies are shared with profiles.
 */
export const jobSchema = Schema.Struct({
  id: jobIdSchema,
  title: Schema.NonEmptyString,
  company: Schema.NonEmptyString,
  /** Job posting page. */
  url: Schema.URLFromString,
  /**
   * When the job was posted, as a UTC instant used for ordering. Date-only sources (Built In)
   * store UTC midnight of the published date; Djinni offline pages without JSON-LD and Indeed pages
   * (which carry no date) use the first fetch time. UIs present it as a UTC calendar date.
   */
  datePosted: Schema.DateTimeUtcFromString,
  /** When the posting page was last fetched; generation time for synthetic jobs. */
  lastFetchedAt: Schema.DateTimeUtcFromString,
  /** Posting was inactive as of `lastFetchedAt`. */
  offline: Schema.Boolean,
  /** Job Markdown, without frontmatter. */
  markdown: Schema.String,
  /** Null when not stated. */
  salary: Schema.NullOr(jobSalarySchema),
  /** Null when not stated. */
  employmentType: Schema.NullOr(employmentTypeSchema),
  /** Empty when not stated. */
  locationTypes: Schema.Array(locationTypeSchema),
  /** Where candidates are considered: ISO 3166-1 alpha-2 codes, or "EUROPE", "EU", "WORLDWIDE"; empty when not stated. */
  candidateCountries: Schema.Array(Schema.Union([countryCodeSchema, candidateRegionSchema])),
});

/** A job: posting facts and Job Markdown, stored by postings. */
export type Job = typeof jobSchema.Type;
