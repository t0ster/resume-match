/** Profile's tables, in the `profile` Postgres schema; private to profile. */
import { isNull } from "drizzle-orm";
import {
  foreignKey,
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
 * Resume version status: processing until its Markdown and structured resume are stored, then
 * ready; failed when processing ended without them, e.g. a PDF without text.
 */
type ResumeVersionStatus = "processing" | "ready" | "failed";

/** Resume line id: "L" + 1-based position. */
type ResumeLineId = `L${number}`;

/** resume-match `StructuredResume`: numbered lines and stated roles. */
interface StructuredResumeColumn {
  lines: readonly { id: ResumeLineId; text: string }[];
  roles: readonly {
    titleLineId: ResumeLineId;
    dateLineId: ResumeLineId;
    /** YYYY-MM or YYYY. */
    startDate: string;
    /** Same format as `startDate`; null when current. */
    endDate: string | null;
    datePrecision: "year" | "month";
  }[];
}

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
    /** Caller-supplied resume version ID; an original version reuses its resume's ID. */
    id: text("id").primaryKey(),
    resumeId: text("resume_id")
      .notNull()
      .references(() => resumes.id, { onDelete: "cascade" }),
    /** Version this one was derived from, of the same resume; NULL for the original version. */
    parentId: text("parent_id"),
    /** Processing until markdown and structured are stored, then ready; failed without them. */
    status: text("status").$type<ResumeVersionStatus>().notNull(),
    /** Resume body, Markdown (no frontmatter); null until ready. */
    markdown: text("markdown"),
    /** resume-match `StructuredResume`: numbered lines and stated roles; independent of the date. Null until ready. */
    structured: jsonb("structured").$type<StructuredResumeColumn>(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("resume_versions_resume_id_id_unique").on(t.resumeId, t.id),
    uniqueIndex("resume_versions_one_original_per_resume").on(t.resumeId).where(isNull(t.parentId)),
    foreignKey({
      name: "resume_versions_parent_fk",
      columns: [t.resumeId, t.parentId],
      foreignColumns: [t.resumeId, t.id],
    }).onDelete("cascade"),
  ],
);
