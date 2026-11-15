/** Profile's tables, in the `profile` Postgres schema; private to profile. */
import { isNull, sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  check,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const schema = pgSchema("profile");

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------- enums (TS-only; stored as text, not enforced in DB) ----------

/** schema.org JobPosting `employmentType`, snake_case; same values as jobs. */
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

/** CEFR level, or native speaker. */
type LanguageLevel = "a1" | "a2" | "b1" | "b2" | "c1" | "c2" | "native";

/**
 * Resume version text status: extracting until its Markdown is stored, then ready; failed when
 * extraction ended without it, e.g. a PDF without text. Analysis status is pipeline's.
 */
type TextStatus = "extracting" | "ready" | "failed";

// ---------- profiles ----------

/** One job seeker: candidate facts and preferences a resume text usually omits. */
export const profiles = schema.table("profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().unique(), // external user id; no FK; one profile per user
  /** Country of residence: ISO 3166-1 alpha-2, e.g. "UA". */
  country: text("country"),
  /** Employment types accepted; empty when not stated. */
  employmentTypes: text("employment_types").$type<EmploymentType>().array().notNull().default([]),
  /** Work arrangements accepted; empty when not stated. */
  locationTypes: text("location_types").$type<LocationType>().array().notNull().default([]),
  /** Level per ISO 639-1 code, e.g. { uk: "native", en: "c1" }; empty when not stated. */
  languages: jsonb("languages").$type<Record<string, LanguageLevel>>().notNull().default({}),
});

// ---------- resumes ----------

/** A user's resume: a title and resume versions. */
export const resumes = schema.table("resumes", {
  /** Caller-supplied resume ID, e.g. "local:alex-example". */
  id: text("id").primaryKey(),
  profileId: uuid("profile_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  /** User-entered resume title, e.g. "Backend engineer"; trimmed and nonblank. */
  title: text("title").notNull(),
  /** Restate invocation that inserted this resume; identifies retries of that creation. */
  creationInvocationId: text("creation_invocation_id"),
  createdAt: createdAt(),
  /** Soft deletion: set when the user removes the resume; deleted resumes are never read. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

// ---------- resume versions ----------

/**
 * One resume text. The original version has parent_id NULL, one per resume; other versions were
 * derived from their parent.
 */
export const resumeVersions = schema.table(
  "resume_versions",
  {
    /**
     * An original version reuses its resume's ID; a derived version has a caller-generated UUID.
     * Resume and version IDs share one namespace; a deleted version's ID stays reserved.
     */
    id: text("id").primaryKey(),
    resumeId: text("resume_id")
      .notNull()
      .references(() => resumes.id, { onDelete: "cascade" }),
    /** Version this one was derived from, of the same resume; NULL for the original version. */
    parentId: text("parent_id"),
    /** NULL means global; a job ID limits matching to that imported job, without a cross-module FK. */
    targetJobId: text("target_job_id"),
    /** User-entered version title, trimmed and nonblank; "Original" for the original version. */
    title: text("title").notNull(),
    /** See {@link TextStatus}. */
    textStatus: text("text_status").$type<TextStatus>().notNull(),
    /** Resume body, Markdown (no frontmatter); null until ready. */
    markdown: text("markdown"),
    /**
     * A non-matchable version: never analyzed or matched; its Markdown can be edited until it
     * becomes matchable (one-way). Never an original.
     */
    nonMatchable: boolean("non_matchable").notNull().default(false),
    /** Restate invocation that inserted this derived version; identifies retries of that creation. */
    creationInvocationId: text("creation_invocation_id"),
    createdAt: createdAt(),
    /** Soft deletion of a derived version; its markdown is cleared and it is never read. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "resume_versions_original_global",
      sql`${t.parentId} IS NOT NULL OR ${t.targetJobId} IS NULL`,
    ),
    check(
      "resume_versions_non_matchable_unscoped",
      sql`NOT ${t.nonMatchable} OR ${t.targetJobId} IS NULL`,
    ),
    check(
      "resume_versions_non_matchable_derived",
      sql`NOT ${t.nonMatchable} OR ${t.parentId} IS NOT NULL`,
    ),
    unique("resume_versions_resume_id_id_unique").on(t.resumeId, t.id),
    uniqueIndex("resume_versions_one_original_per_resume").on(t.resumeId).where(isNull(t.parentId)),
    foreignKey({
      name: "resume_versions_parent_fk",
      columns: [t.resumeId, t.parentId],
      foreignColumns: [t.resumeId, t.id],
    }).onDelete("cascade"),
  ],
);
