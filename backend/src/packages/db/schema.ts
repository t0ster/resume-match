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

/** Pipeline stage of a job for a candidate; declaration order = board order. Never rename stored values. */
const Stage = {
  Applied: "applied",
  Interviewing: "interviewing",
  Offer: "offer",
  Accepted: "accepted",
  Rejected: "rejected",
  Withdrawn: "withdrawn",
} as const;
type Stage = (typeof Stage)[keyof typeof Stage];

/** schema.org JobPosting `employmentType`, snake_case; same values as job and candidate metadata. */
const EmploymentType = {
  FullTime: "full_time",
  PartTime: "part_time",
  Contractor: "contractor",
  Temporary: "temporary",
  Intern: "intern",
  Volunteer: "volunteer",
  PerDiem: "per_diem",
  Other: "other",
} as const;
type EmploymentType = (typeof EmploymentType)[keyof typeof EmploymentType];

/** Work arrangement; "telecommute" is remote. */
const LocationType = {
  Telecommute: "telecommute",
  Onsite: "onsite",
  Hybrid: "hybrid",
} as const;
type LocationType = (typeof LocationType)[keyof typeof LocationType];

/** CEFR level, or native speaker. */
const LanguageLevel = {
  A1: "a1",
  A2: "a2",
  B1: "b1",
  B2: "b2",
  C1: "c1",
  C2: "c2",
  Native: "native",
} as const;
type LanguageLevel = (typeof LanguageLevel)[keyof typeof LanguageLevel];

/** Lifecycle of a background-computed result: processing until stored, then ready. */
const ProcessingStatus = {
  Processing: "processing",
  Ready: "ready",
} as const;
type ProcessingStatus = (typeof ProcessingStatus)[keyof typeof ProcessingStatus];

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

// ---------- resume-match matching types ----------

/** Whether a candidate meets one job criterion; missing evidence is `unknown`, not `not_met`. */
const Assessment = {
  Met: "met",
  NotMet: "not_met",
  Unknown: "unknown",
} as const;
type Assessment = (typeof Assessment)[keyof typeof Assessment];

/** Assessment of one job criterion against a candidate resume (resume-match `CriterionAssessment`). */
interface CriterionAssessment {
  /** Criterion id in the matched structured job. */
  criterionId: string;
  assessment: Assessment;
  /** Resume line ids ("L1", ...); empty when nothing in the resume relates. */
  candidateEvidenceIds: string[];
  /** Short justification grounded in the cited evidence. */
  reason: string;
  /** Question to ask the candidate when `assessment` is "unknown". */
  followUpQuestion?: string;
}

// ---------- profiles ----------

export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().unique(), // external user id; no FK; one profile per user
});

// ---------- candidates ----------

/** A person applying for one kind of role: title, candidate metadata and the job list. */
export const candidates = pgTable("candidates", {
  /** Caller-supplied candidate ID, e.g. "local:alex-example". */
  id: text("id").primaryKey(),
  profileId: uuid("profile_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  /** User-entered candidate title, e.g. "Backend engineer"; trimmed and nonblank. */
  title: text("title").notNull(),
  /** Country of residence: ISO 3166-1 alpha-2, e.g. "UA". */
  country: text("country"),
  /** Employment types the candidate accepts; empty when not stated. */
  employmentTypes: text("employment_types").array().$type<EmploymentType[]>().notNull().default([]),
  /** Work arrangements the candidate accepts; empty when not stated. */
  locationTypes: text("location_types").array().$type<LocationType[]>().notNull().default([]),
  /** Level per ISO 639-1 code, e.g. { uk: "native", en: "c1" }; empty when not stated. */
  languages: jsonb("languages").$type<Record<string, LanguageLevel>>().notNull().default({}),
  createdAt: createdAt(),
  /** Soft deletion: set when the user removes the candidate; deleted candidates are never read. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

// ---------- resumes ----------

/**
 * One version of a candidate's resume. The root resume (parent_id NULL, one per candidate) is
 * matched against the job list; other resumes were derived from their parent.
 */
export const resumes = pgTable(
  "resumes",
  {
    /** Caller-supplied resume ID, e.g. "local:alex-example"; a root resume may reuse its candidate's ID. */
    id: text("id").primaryKey(),
    candidateId: text("candidate_id")
      .notNull()
      .references(() => candidates.id, { onDelete: "cascade" }),
    /** Resume this one was derived from, of the same candidate; NULL for the root resume. */
    parentId: text("parent_id"),
    /** Processing until markdown and structured are stored, then ready. */
    status: text("status").$type<ProcessingStatus>().notNull(),
    /** Resume body, Markdown (no frontmatter); null until ready. */
    markdown: text("markdown"),
    /** resume-match `StructuredResume`: numbered lines and stated roles; independent of the date. Null until ready. */
    structured: jsonb("structured").$type<StructuredResumeColumn>(),
    createdAt: createdAt(),
    /** Soft deletion: deleted resumes are never read. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    unique("resumes_candidate_id_id_unique").on(t.candidateId, t.id),
    uniqueIndex("resumes_one_root_per_candidate").on(t.candidateId).where(isNull(t.parentId)),
    foreignKey({
      name: "resumes_parent_fk",
      columns: [t.candidateId, t.parentId],
      foreignColumns: [t.candidateId, t.id],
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
  /** Job-only classifier results by classifier id, shared across candidates; shapes owned by `classify`. */
  classifierResults: jsonb("classifier_results").$type<Record<string, unknown>>(),
  createdAt: createdAt(),
});

// ---------- candidate jobs (job list + triage; stages are app-level, see Stage) ----------

/**
 * One job in a candidate's job list, with the user's triage.
 * stage NULL     => untriaged (inbox).
 * hidden_at set  => "don't show again"; never hard-delete, or the job resurfaces.
 */
export const candidateJobs = pgTable(
  "candidate_jobs",
  {
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    candidateId: text("candidate_id")
      .notNull()
      .references(() => candidates.id, { onDelete: "cascade" }),
    seenAt: timestamp("seen_at", { withTimezone: true }),
    stage: text("stage").$type<Stage>(),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }),
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    starredAt: timestamp("starred_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.candidateId, t.jobId] })],
);

// ---------- matches (resume × job) ----------

/** One resume matched against one job of its candidate's job list. */
export const matches = pgTable(
  "matches",
  {
    resumeId: text("resume_id").notNull(),
    jobId: text("job_id").notNull(),
    /** The resume's candidate; ties the match to a job list entry of that candidate. */
    candidateId: text("candidate_id").notNull(),
    /**
     * Processing while a match runs, then ready; re-matching returns it to processing and
     * criterion_assessments keeps the previous match until replaced.
     */
    status: text("status").$type<ProcessingStatus>().notNull(),
    /** resume-match `CriterionAssessment[]`: one entry per job criterion, in job order; no overall score; NULL until first matched. */
    criterionAssessments: jsonb("criterion_assessments").$type<CriterionAssessment[]>(),
    /** Month the criterion assessments are as of, "YYYY-MM": current roles' durations count up to it. NULL until first matched. */
    asOf: text("as_of"),
    /** resume-match resume–job classifier results by classifier id; shapes owned by `classify`. */
    classifierResults: jsonb("classifier_results").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.resumeId, t.jobId] }),
    foreignKey({
      name: "matches_resume_fk",
      columns: [t.candidateId, t.resumeId],
      foreignColumns: [resumes.candidateId, resumes.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "matches_candidate_job_fk",
      columns: [t.candidateId, t.jobId],
      foreignColumns: [candidateJobs.candidateId, candidateJobs.jobId],
    }).onDelete("cascade"),
  ],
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

/** Labels on a candidate job. */
export const candidateJobLabels = pgTable(
  "candidate_job_labels",
  {
    jobId: text("job_id").notNull(),
    candidateId: text("candidate_id").notNull(),
    labelId: uuid("label_id")
      .notNull()
      .references(() => labels.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.candidateId, t.jobId, t.labelId] }),
    foreignKey({
      name: "cjl_candidate_job_fk",
      columns: [t.candidateId, t.jobId],
      foreignColumns: [candidateJobs.candidateId, candidateJobs.jobId],
    }).onDelete("cascade"),
  ],
);
