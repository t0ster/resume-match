/**
 * Built In job page metadata, raw as the page publishes it, as kept in `jobs.meta`; job sources
 * normalize it.
 * @packageDocumentation
 */
import { Schema } from "effect";

import { employmentTypeSchema, locationTypeSchema, salaryPeriodSchema } from "./lib/schema-org";

/** A JSON-LD object with known fields; unlisted fields are kept as published JSON. */
const open = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Schema.StructWithRest(Schema.Struct(fields), [Schema.Record(Schema.String, Schema.Json)]);

const oneOrMany = <S extends Schema.Top>(item: S) => Schema.Union([item, Schema.Array(item)]);

const typeField = { "@type": Schema.optionalKey(Schema.String) };

/** A schema.org Place: an office address, `addressCountry` ISO 3166-1 alpha-3. */
const placeSchema = open({
  ...typeField,
  address: Schema.optionalKey(
    open({
      ...typeField,
      streetAddress: Schema.optionalKey(Schema.String),
      addressLocality: Schema.optionalKey(Schema.String),
      addressRegion: Schema.optionalKey(Schema.String),
      postalCode: Schema.optionalKey(Schema.String),
      addressCountry: Schema.optionalKey(Schema.String),
    }),
  ),
  geo: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
});

/**
 * The schema.org JobPosting JSON-LD as published, without `description` (that is the Markdown);
 * fields not listed here are kept as published JSON.
 */
export const jobPostingSchema = open({
  "@type": Schema.Literal("JobPosting"),
  title: Schema.NonEmptyString,
  directApply: Schema.optionalKey(Schema.Boolean),
  jobLocationType: Schema.optionalKey(locationTypeSchema),
  identifier: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
  /** Date only, e.g. "2026-11-02". */
  datePosted: Schema.String.check(
    Schema.makeFilter((date) => isPlainDate(date) || `Expected a YYYY-MM-DD date, got "${date}"`),
  ),
  /** Timestamp with offset, e.g. "2026-12-04T11:41:39+00:00"; Temporal rejects impossible dates. */
  validThrough: Schema.optionalKey(
    Schema.String.check(
      Schema.makeFilter(
        (text) => isInstant(text) || `Expected a timestamp with offset, got "${text}"`,
      ),
    ),
  ),
  employmentType: Schema.optionalKey(employmentTypeSchema),
  baseSalary: Schema.optionalKey(
    open({
      ...typeField,
      currency: Schema.String,
      value: open({
        ...typeField,
        minValue: Schema.Number,
        maxValue: Schema.Number,
        unitText: salaryPeriodSchema,
      }),
    }),
  ),
  /** Countries candidates may live in; `name` is ISO 3166-1 alpha-3. */
  applicantLocationRequirements: Schema.optionalKey(
    oneOrMany(open({ ...typeField, name: Schema.String })),
  ),
  jobLocation: Schema.optionalKey(oneOrMany(placeSchema)),
  hiringOrganization: open({
    ...typeField,
    name: Schema.NonEmptyString,
    sameAs: Schema.optionalKey(Schema.String),
    logo: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
  }),
  /** One industry or a list, e.g. "Other" or ["Software", "Fintech"]. */
  industry: Schema.optionalKey(oneOrMany(Schema.String)),
  /** One benefit or a list, e.g. "Offers a remote work program". */
  jobBenefits: Schema.optionalKey(oneOrMany(Schema.String)),
});

/** A published Built In JobPosting, without `description`. */
export type BuiltinJobPosting = typeof jobPostingSchema.Type;

/** A Built In job page's metadata, as kept in `jobs.meta`. */
export const builtinJobMetaSchema = Schema.Struct({
  /** Stable source listing ID, independent of the URL slug, e.g. "builtin:12005513". */
  id: Schema.String,
  source: Schema.Literal("builtin"),
  url: Schema.String,
  title: Schema.String,
  /** The page showed the "Sorry, this job was removed" banner at fetch time. */
  offline: Schema.Boolean,
  company: Schema.String,
  companyProfileUrl: Schema.optional(Schema.String),
  /** When the crawler last fetched the job page. */
  lastFetchedAt: Schema.DateTimeUtcFromString,
  /** The JobPosting JSON-LD as published, without `description` (that is the Markdown). */
  jobPosting: jobPostingSchema,
  /** Posting header card texts as written, e.g. arrangement "Remote or Hybrid". */
  header: Schema.Struct({
    /** Work arrangement label, e.g. "Remote or Hybrid". */
    arrangement: Schema.optional(Schema.String),
    /** Salary text, e.g. "63K-153K Annually". */
    salary: Schema.optional(Schema.String),
    /** Seniority text, e.g. "Senior level". */
    seniority: Schema.optional(Schema.String),
    /** "N Locations" tooltip entries, e.g. ["ES", "DE"], or the single location text. */
    locations: Schema.optional(Schema.Array(Schema.String)),
    /** Badges, e.g. "Be an Early Applicant". */
    badges: Schema.optional(Schema.Array(Schema.String)),
  }),
  /** Built In-generated "The Role" summary. */
  builtinSummary: Schema.optional(Schema.String),
  /** Built In-generated "Skills Required" list. */
  builtinSkills: Schema.optional(Schema.Array(Schema.String)),
});

/** Built In job page metadata. */
export type BuiltinJobMeta = typeof builtinJobMetaSchema.Type;

/** Whether the text is a valid date-only `YYYY-MM-DD`. */
function isPlainDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  try {
    Temporal.PlainDate.from(text, { overflow: "reject" });
    return true;
  } catch {
    return false;
  }
}

/** Whether the text is a valid timestamp with an offset. */
function isInstant(text: string): boolean {
  try {
    Temporal.Instant.from(text);
    return true;
  } catch {
    return false;
  }
}
