/**
 * Djinni job page metadata, in the source's own shape, as kept in `jobs.meta`.
 * @packageDocumentation
 */
import { Schema } from "effect";

import { employmentTypeSchema, locationTypeSchema, salaryPeriodSchema } from "./lib/schema-org";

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

/** A salary as Djinni states it. */
export type DjinniSalary = typeof djinniSalarySchema.Type;

/** A job site work arrangement. */
export type LocationType = typeof locationTypeSchema.Type;

/** CEFR level, or native speaker, as Djinni publishes it. */
const languageLevelSchema = Schema.Literals(["A1", "A2", "B1", "B2", "C1", "C2", "NATIVE"]);

/** A language level as Djinni states it. */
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

/** A Djinni company type. */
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
  /** Fetch time when an offline page omits its JobPosting JSON-LD. */
  datePosted: Schema.DateTimeUtcFromString,
  /** When the crawler last fetched the job page. */
  lastFetchedAt: Schema.DateTimeUtcFromString,
});

/** Djinni job metadata from a job page's frontmatter. */
export type DjinniJobMeta = typeof djinniJobMetaSchema.Type;
