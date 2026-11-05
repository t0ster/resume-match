/** Postings' tables, in the `postings` Postgres schema; private to postings. */
import { bigint, boolean, jsonb, pgSchema, text, timestamp } from "drizzle-orm/pg-core";

export const schema = pgSchema("postings");

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------- enums (TS-only; stored as text, not enforced in DB) ----------

/** schema.org JobPosting `employmentType`, snake_case. */
type EmploymentType =
  | "full_time"
  | "part_time"
  | "contractor"
  | "temporary"
  | "intern"
  | "volunteer"
  | "per_diem"
  | "other";

/** Work arrangement; "telecommute" is remote. */
type LocationType = "telecommute" | "onsite" | "hybrid";

/** resume-match `JobSalary`: published ranges, or the source's relative level. */
type SalaryColumn =
  | readonly [SalaryRangeColumn, ...SalaryRangeColumn[]]
  | { level: number; maxLevel: number };

/** One salary range; `currency`: ISO 4217, absent when unknown. */
interface SalaryRangeColumn {
  location?: string;
  min: number;
  max: number;
  currency?: string;
  period: "hour" | "day" | "week" | "month" | "year";
  consideredMax?: number;
}

// ---------- jobs (global, shared) ----------

/**
 * A global job posting from a job source: posting facts and Job Markdown; shared by every profile.
 * Its analysis (structured job, job classifiers) is owned by pipeline.
 */
export const jobs = schema.table("jobs", {
  /** Source-supplied job ID (resume-match `Job.id`), e.g. "djinni:853571". */
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  company: text("company").notNull(),
  /** Job posting page. */
  url: text("url").notNull(),
  datePosted: timestamp("date_posted", { withTimezone: true }).notNull(),
  /** When the posting page was last fetched. */
  lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }).notNull(),
  /** Posting was inactive/removed as of `last_fetched_at` (e.g. Djinni "no longer active" banner). */
  offline: boolean("offline").notNull().default(false),
  /** Job Markdown, without frontmatter. */
  markdown: text("markdown").notNull(),
  /** NULL when not stated. */
  salary: jsonb("salary").$type<SalaryColumn>(),
  /** schema.org JobPosting `employmentType`; NULL when not stated. */
  employmentType: text("employment_type").$type<EmploymentType>(),
  /** Work arrangements; empty when not stated. */
  locationTypes: text("location_types").$type<LocationType>().array().notNull().default([]),
  /** Where candidates are considered: ISO 3166-1 alpha-2 codes, or "EUROPE", "EU", "WORLDWIDE"; empty when not stated. */
  candidateCountries: text("candidate_countries").array().notNull().default([]),
  /** The job source's own metadata, as crawled (e.g. Djinni frontmatter). */
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  /** Incremented by every write in the same statement; orders copies of the posting. */
  revision: bigint("revision", { mode: "number" }).notNull().default(1),
  createdAt: createdAt(),
});
