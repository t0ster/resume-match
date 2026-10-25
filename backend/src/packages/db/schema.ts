import { isNull } from "drizzle-orm";
import {
  boolean,
  foreignKey,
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

/** Pipeline stage of a job for a resume. Never rename stored values. */
type Stage = "applied" | "interviewing" | "offer" | "accepted" | "rejected" | "withdrawn";

/** schema.org JobPosting `employmentType`, snake_case; same values as jobs and resumes. */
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

/** Lifecycle of a background-computed result: processing until stored, then ready. */
type ProcessingStatus = "processing" | "ready";

/** A resume–job match: processing from when matching starts, then ready once the match is stored,
 * or failed when matching ended without one; a retry starts processing again. Ready is final. */
type MatchStatus = "processing" | "ready" | "failed";

/** Resume line id: "L" + 1-based position. */
type ResumeLineId = `L${number}`;

/** resume-match `StructuredResume`: numbered lines and stated roles. */
interface StructuredResumeColumn {
  lines: { id: ResumeLineId; text: string }[];
  roles: {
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
  criterions: {
    id: string;
    description: string;
    importance: "required" | "preferred";
    /** Keys into `evidence`. */
    evidenceIds: string[];
  }[];
  /** Exact job Markdown substrings by evidence ID. */
  evidence: Record<string, { quote: string }>;
}

// ---------- classify results (shapes owned by `classify`) ----------

/** One classifier's 0–1 score. */
interface ClassifierScore {
  score: number;
}

/** Job-only classifier results by classifier ID; absent keys mean no result. */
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

/** Resume–job classifier results by classifier ID; absent keys mean no result. */
interface ResumeJobClassifierResultsColumn {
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
  resumeEvidenceIds: string[];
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
  employmentTypes: text("employment_types").array().$type<EmploymentType[]>().notNull().default([]),
  /** Work arrangements accepted; empty when not stated. */
  locationTypes: text("location_types").array().$type<LocationType[]>().notNull().default([]),
  /** Level per ISO 639-1 code, e.g. { uk: "native", en: "c1" }; empty when not stated. */
  languages: jsonb("languages").$type<Record<string, LanguageLevel>>().notNull().default({}),
});

// ---------- resume buckets ----------

/** A user's resume bucket: a title and resumes. */
export const resumeBuckets = pgTable("resume_buckets", {
  /** Caller-supplied resume bucket ID, e.g. "local:alex-example". */
  id: text("id").primaryKey(),
  profileId: uuid("profile_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  /** User-entered resume bucket title, e.g. "Backend engineer"; trimmed and nonblank. */
  title: text("title").notNull(),
  createdAt: createdAt(),
  /** Soft deletion: set when the user removes the bucket; deleted buckets are never read. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

// ---------- resumes ----------

/**
 * One resume text with facts the text usually omits. The original resume has parent_id NULL, one
 * per bucket; other resumes were derived from their parent.
 */
export const resumes = pgTable(
  "resumes",
  {
    /** Caller-supplied resume ID, e.g. "local:alex-example"; an original resume may reuse its bucket's ID. */
    id: text("id").primaryKey(),
    bucketId: text("bucket_id")
      .notNull()
      .references(() => resumeBuckets.id, { onDelete: "cascade" }),
    /** Resume this one was derived from, of the same bucket; NULL for the original resume. */
    parentId: text("parent_id"),
    /** Processing until markdown and structured are stored, then ready. */
    status: text("status").$type<ProcessingStatus>().notNull(),
    /** Country of residence: ISO 3166-1 alpha-2, e.g. "UA". */
    country: text("country"),
    /** Employment types accepted; empty when not stated. */
    employmentTypes: text("employment_types")
      .array()
      .$type<EmploymentType[]>()
      .notNull()
      .default([]),
    /** Work arrangements accepted; empty when not stated. */
    locationTypes: text("location_types").array().$type<LocationType[]>().notNull().default([]),
    /** Level per ISO 639-1 code, e.g. { uk: "native", en: "c1" }; empty when not stated. */
    languages: jsonb("languages").$type<Record<string, LanguageLevel>>().notNull().default({}),
    /** Resume body, Markdown (no frontmatter); null until ready. */
    markdown: text("markdown"),
    /** resume-match `StructuredResume`: numbered lines and stated roles; independent of the date. Null until ready. */
    structured: jsonb("structured").$type<StructuredResumeColumn>(),
    createdAt: createdAt(),
    /** Soft deletion: deleted resumes are never read. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    unique("resumes_bucket_id_id_unique").on(t.bucketId, t.id),
    uniqueIndex("resumes_one_original_per_bucket").on(t.bucketId).where(isNull(t.parentId)),
    foreignKey({
      name: "resumes_parent_fk",
      columns: [t.bucketId, t.parentId],
      foreignColumns: [t.bucketId, t.id],
    }).onDelete("cascade"),
  ],
);

// ---------- jobs (global, shared) ----------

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
  /** Job description body, Markdown (no frontmatter). */
  markdown: text("markdown").notNull(),
  /** NULL when not stated. */
  salary: jsonb("salary").$type<SalaryColumn>(),
  /** schema.org JobPosting `employmentType`; NULL when not stated. */
  employmentType: text("employment_type").$type<EmploymentType>(),
  /** Work arrangements; empty when not stated. */
  locationTypes: text("location_types").array().$type<LocationType[]>().notNull().default([]),
  /** Where candidates are considered: ISO 3166-1 alpha-2 codes, or "EUROPE", "EU", "WORLDWIDE"; empty when not stated. */
  candidateCountries: text("candidate_countries").array().notNull().default([]),
  /** The job source's own metadata, as crawled (e.g. Djinni frontmatter). */
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  /** resume-match `StructuredJob`: criterions and evidence; NULL = not computed yet. */
  structured: jsonb("structured").$type<StructuredJobColumn>(),
  /** Job-only classifier results by classifier id, shared across resumes; shapes owned by `classify`. */
  classifierResults: jsonb("classifier_results").$type<JobClassifierResultsColumn>(),
  createdAt: createdAt(),
});

// ---------- resume jobs (match + triage; stages are app-level, see Stage) ----------

/**
 * One job in a resume's job list: its resume-match match and the user's triage.
 * stage NULL     => untriaged (inbox).
 * hidden_at set  => "don't show again"; never hard-delete, or the job resurfaces.
 */
export const resumeJobs = pgTable(
  "resume_jobs",
  {
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    resumeId: text("resume_id")
      .notNull()
      .references(() => resumes.id, { onDelete: "cascade" }),
    // match (resume-match)
    /** See {@link MatchStatus}. */
    matchStatus: text("match_status").$type<MatchStatus>().notNull(),
    /** resume-match `CriterionAssessment[]`: one entry per job criterion, in job order; no overall score; NULL until first matched. */
    criterionAssessments: jsonb("criterion_assessments").$type<CriterionAssessment[]>(),
    /** Month the criterion assessments are as of, "YYYY-MM": current roles' durations count up to it. NULL until first matched. */
    matchedAsOf: text("matched_as_of"),
    /** resume-match resume–job classifier results by classifier id; shapes owned by `classify`. */
    classifierResults: jsonb("classifier_results").$type<ResumeJobClassifierResultsColumn>(),
    // triage
    seenAt: timestamp("seen_at", { withTimezone: true }),
    stage: text("stage").$type<Stage>(),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }),
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    starredAt: timestamp("starred_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.resumeId, t.jobId] })],
);

// ---------- labels (user tags) ----------

/** Flat for now; nesting (parent_id → labels.id) is a planned feature, add as nullable column. */
export const labels = pgTable("labels", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileId: uuid("profile_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color"),
  createdAt: createdAt(),
});

/** Labels on a resume job. */
export const resumeJobLabels = pgTable(
  "resume_job_labels",
  {
    jobId: text("job_id").notNull(),
    resumeId: text("resume_id").notNull(),
    labelId: uuid("label_id")
      .notNull()
      .references(() => labels.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.resumeId, t.jobId, t.labelId] }),
    foreignKey({
      name: "resume_job_labels_resume_job_fk",
      columns: [t.resumeId, t.jobId],
      foreignColumns: [resumeJobs.resumeId, resumeJobs.jobId],
    }).onDelete("cascade"),
  ],
);
