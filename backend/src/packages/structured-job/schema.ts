/**
 * Side-effect-free job contracts, shared by job sources, storage, matching and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

/** Salary periods: schema.org `unitText` values in snake_case. */
export const salaryPeriodSchema = z.enum(["hour", "day", "week", "month", "year"]);

/** Salary period inferred from `salaryPeriodSchema`. */
export type SalaryPeriod = z.infer<typeof salaryPeriodSchema>;

/**
 * Salary: a published range (`consideredMax`: the employer still considers up to this), or, when
 * unpublished, the source's level relative to its other jobs (e.g. Djinni: 1 below average … 4
 * top range).
 */
export const jobSalarySchema = z.union([
  z.object({
    min: z.number(),
    max: z.number(),
    consideredMax: z.number().optional(),
    currency: z.string(),
    period: salaryPeriodSchema,
  }),
  z.object({ level: z.number(), maxLevel: z.number() }),
]);

/** Job salary inferred from `jobSalarySchema`. */
export type JobSalary = z.infer<typeof jobSalarySchema>;

/** One job requirement, independently assessable against a candidate. */
export const jobCriterionSchema = z.object({
  id: z.string().min(1),
  /** One specific requirement, e.g. "4+ years of full-stack development". */
  description: z.string(),
  importance: z.enum(["required", "preferred"]),
  /** Keys into `StructuredJob.evidence`. */
  evidenceIds: z.array(z.string()),
});

/** One job requirement inferred from `jobCriterionSchema`. */
export type JobCriterion = z.infer<typeof jobCriterionSchema>;

/** Requirements of one job: criterions and the job quotes they rest on. */
export const structuredJobSchema = z.object({
  criterions: z.array(jobCriterionSchema),
  /** Exact job Markdown substrings by evidence ID; criterions may share a quote. */
  evidence: z.record(z.string(), z.object({ quote: z.string() })),
});

/** Structured job inferred from `structuredJobSchema`. */
export type StructuredJob = z.infer<typeof structuredJobSchema>;

/** ISO 3166-1 alpha-2 country code, e.g. "UA"; shared with resumes. */
export const countryCodeSchema = z.string().regex(/^[A-Z]{2}$/);

/** schema.org JobPosting `employmentType`, snake_case; shared with resumes. */
export const employmentTypeSchema = z.enum([
  "full_time",
  "part_time",
  "contractor",
  "temporary",
  "intern",
  "volunteer",
  "per_diem",
  "other",
]);

/** Work arrangement; "telecommute" is remote; shared with resumes. */
export const locationTypeSchema = z.enum(["telecommute", "onsite", "hybrid"]);

/**
 * Parses a source-independent job: posting facts, description Markdown and, once extracted, its
 * structured job. Each job source converts its own vocabulary to these; source-specific fields
 * stay with the source. Enum values are snake_case (schema.org `employmentType`); ISO codes stay as
 * published. Vocabularies are shared with resumes.
 */
export const jobSchema = z.object({
  /** Stable source-supplied job ID, e.g. "djinni:853571". */
  id: z.string().min(1).regex(/\S/),
  title: z.string().regex(/\S/),
  company: z.string().regex(/\S/),
  /** Job posting page. */
  url: z.url(),
  /** UTC, e.g. "2026-10-14T10:42:36Z". */
  datePosted: z.iso.datetime(),
  /** When the posting page was last fetched, UTC; generation time for synthetic jobs. */
  lastFetchedAt: z.iso.datetime(),
  /** Posting was inactive as of `lastFetchedAt`. */
  offline: z.boolean(),
  /** Job description body, Markdown without frontmatter. */
  markdown: z.string(),
  /** Null when not stated. */
  salary: jobSalarySchema.nullable(),
  /** Null when not stated. */
  employmentType: employmentTypeSchema.nullable(),
  /** Empty when not stated. */
  locationTypes: z.array(locationTypeSchema),
  /** Where candidates are considered: ISO 3166-1 alpha-2 codes, or "EUROPE", "EU", "WORLDWIDE"; empty when not stated. */
  candidateCountries: z.array(z.union([countryCodeSchema, z.enum(["EUROPE", "EU", "WORLDWIDE"])])),
  /** Null until extracted from `markdown`. */
  structured: structuredJobSchema.nullable(),
});

/** Job inferred from `jobSchema`. */
export type Job = z.infer<typeof jobSchema>;
