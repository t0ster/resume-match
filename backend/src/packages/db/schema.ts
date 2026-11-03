import { isNull } from "drizzle-orm";
import {
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------- enums (TS-only; stored as text, not enforced in DB) ----------

/** Pipeline stage of a job for a user. Never rename stored values. */
type Stage = "applied" | "interviewing" | "offer" | "accepted" | "rejected" | "withdrawn";

/** schema.org JobPosting `employmentType`, snake_case; same values as jobs and profiles. */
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

/** Assessment status: processing from when matching starts, ready once the criterion assessments
 * are stored, or failed when matching ended without them; a retry or recompute starts processing
 * again. */
type AssessmentStatus = "processing" | "ready" | "failed";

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

/** resume-match `JobSalary`: a published range, or the source's relative level. */
type SalaryColumn =
  | {
      min: number;
      max: number;
      consideredMax?: number;
      currency: string;
      period: "hour" | "day" | "week" | "month" | "year";
    }
  | { level: number; maxLevel: number };

/** resume-match `StructuredJob`: criterions and the job quotes they rest on. */
interface StructuredJobColumn {
  criterions: readonly {
    id: string;
    description: string;
    importance: "required" | "preferred";
    /** Keys into `evidence`. */
    evidenceIds: readonly string[];
  }[];
  /** Exact job Markdown substrings by evidence ID. */
  evidence: Record<string, { quote: string }>;
}

// ---------- classify results (shapes owned by `classify`) ----------

/** One classifier's 0–1 score. */
interface ClassifierScore {
  score: number;
}

/** Job classifier results by classifier ID; absent keys mean no result. */
interface JobClassifierResultsColumn {
  "job-professionalism"?: ClassifierScore;
  "job-professionalism-extended"?: ClassifierScore & {
    aspects: {
      roleSpecificity: ClassifierScore;
      requirementAssessability: ClassifierScore;
      requirementPriority: ClassifierScore;
      requirementRelevance: ClassifierScore;
      organizationalContext: ClassifierScore;
      realisticExpectationDisclosure: ClassifierScore;
      internalConsistency: ClassifierScore;
    };
  };
}

/** Match classifier results by classifier ID; absent keys mean no result. */
interface MatchClassifierResultsColumn {
  "cv-relevance"?: ClassifierScore;
  "seniority-fit"?: ClassifierScore;
}

// ---------- resume-match matching types ----------

/** Whether a candidate meets one job criterion; missing evidence is `unknown`, not `not_met`. */
type Assessment = "met" | "not_met" | "unknown";

/** Assessment of one job criterion against a candidate resume (resume-match `CriterionAssessment`). */
interface CriterionAssessment {
  /** Criterion id in the matched structured job. */
  criterionId: string;
  assessment: Assessment;
  /** Resume line ids ("L1", ...); empty when nothing in the resume relates. */
  resumeEvidenceIds: readonly ResumeLineId[];
  /** Short justification grounded in the cited evidence. */
  reason: string;
  /** Question to ask the candidate when `assessment` is "unknown". */
  followUpQuestion?: string;
}

// ---------- profiles ----------

/** One job seeker: candidate facts and preferences a resume text usually omits. */
export const profiles = pgTable("profiles", {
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
export const resumes = pgTable("resumes", {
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
export const resumeVersions = pgTable(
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

// ---------- jobs (global, shared) ----------

/**
 * A global job from a job source: posting facts, Job Markdown, structured job and job classifier
 * results; shared by every profile.
 */
export const jobs = pgTable("jobs", {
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
  /** resume-match `StructuredJob`: criterions and evidence; NULL = not computed yet. */
  structured: jsonb("structured").$type<StructuredJobColumn>(),
  /** Job classifier results by classifier id, shared across resumes; shapes owned by `classify`. */
  classifierResults: jsonb("classifier_results").$type<JobClassifierResultsColumn>(),
  createdAt: createdAt(),
});

// ---------- profile jobs (triage; stages are app-level, see Stage) ----------

/**
 * One job in a user's job list: the user's triage, shared by all their resumes. Added when the
 * job is saved to the list, e.g. by import or recompute; deleting a resume keeps it.
 * stage NULL     => untriaged (inbox).
 * archived_at set => archived; out of the inbox, kept everywhere else. Setting any stage, or none, clears it.
 * trashed_at set => in the trash; never hard-delete, or the job resurfaces.
 * deleted_at set => deleted from the trash; hidden everywhere, kept so imports do not re-add it.
 */
export const profileJobs = pgTable(
  "profile_jobs",
  {
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    seenAt: timestamp("seen_at", { withTimezone: true }),
    stage: text("stage").$type<Stage>(),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    trashedAt: timestamp("trashed_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    starredAt: timestamp("starred_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.jobId] })],
);

// ---------- resume version jobs (matches) ----------

/**
 * One match per row: a resume version's criterion assessments and classifier results for a job.
 */
export const resumeVersionJobs = pgTable(
  "resume_version_jobs",
  {
    resumeVersionId: text("resume_version_id")
      .notNull()
      .references(() => resumeVersions.id, { onDelete: "cascade" }),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    /** See {@link AssessmentStatus}. */
    assessmentStatus: text("assessment_status").$type<AssessmentStatus>().notNull(),
    /** resume-match `CriterionAssessment[]`: one entry per job criterion, in job order; no overall score; NULL while not stored, including during and after a failed recompute. */
    criterionAssessments: jsonb("criterion_assessments").$type<readonly CriterionAssessment[]>(),
    /** Month the criterion assessments are as of, "YYYY-MM": current roles' durations count up to it. NULL while assessments are not stored. */
    assessedAsOf: text("assessed_as_of"),
    /** resume-match match classifier results by classifier id; shapes owned by `classify`. */
    classifierResults: jsonb("classifier_results").$type<MatchClassifierResultsColumn>(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.resumeVersionId, t.jobId] })],
);

// ---------- labels (user tags) ----------

/**
 * A profile's label. Flat for now; nesting (parent_id → labels.id) is a planned feature, add as
 * nullable column.
 */
export const labels = pgTable("labels", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileId: uuid("profile_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color"),
  createdAt: createdAt(),
});

/** Labels on a profile job. */
export const profileJobLabels = pgTable(
  "profile_job_labels",
  {
    profileId: uuid("profile_id").notNull(),
    jobId: text("job_id").notNull(),
    labelId: uuid("label_id")
      .notNull()
      .references(() => labels.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.profileId, t.jobId, t.labelId] }),
    foreignKey({
      name: "profile_job_labels_profile_job_fk",
      columns: [t.profileId, t.jobId],
      foreignColumns: [profileJobs.profileId, profileJobs.jobId],
    }).onDelete("cascade"),
  ],
);

// ---------- todos (reference feed demo) ----------

/** A user's todo. Deleted todos are kept so their positions stay valid as list cursors. */
export const todos = pgTable(
  "todos",
  {
    /** Browser-generated UUID, unique per user; repeated creation with it is idempotent. */
    id: uuid("id").notNull(),
    userId: text("user_id").notNull(), // external user id; no FK
    title: text("title").notNull(),
    completed: boolean("completed").notNull().default(false),
    /** Server-assigned, monotonic; lists order and page by it, newest (highest) first. */
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    /** Incremented by every change, so clients can tell the newer of two copies. */
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Soft deletion: deleted todos are never listed or changed. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    // Per user: another user's ID behaves exactly like an unused one.
    primaryKey({ columns: [t.userId, t.id] }),
    index("todos_live_user_seq_idx").on(t.userId, t.seq).where(isNull(t.deletedAt)),
    index("todos_live_user_completed_seq_idx")
      .on(t.userId, t.completed, t.seq)
      .where(isNull(t.deletedAt)),
  ],
);
