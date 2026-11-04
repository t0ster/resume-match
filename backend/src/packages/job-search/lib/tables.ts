import { sql } from "drizzle-orm";
/**
 * Job-search's tables, in the `search` Postgres schema; private to job-search. Profiles, resume
 * versions and catalog jobs are referenced by ID only, without foreign keys: other modules own them.
 */
import {
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const schema = pgSchema("search");

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------- enums (TS-only; stored as text, not enforced in DB) ----------

/** Pipeline stage of a job for a user. Never rename stored values. */
type Stage = "applied" | "interviewing" | "offer" | "accepted" | "rejected" | "withdrawn";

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

/** Assessment status: processing from when matching starts, ready once the criterion assessments
 * are stored, or failed when matching ended without them; a retry or recompute starts processing
 * again. */
type AssessmentStatus = "processing" | "ready" | "failed";

/** Resume line id: "L" + 1-based position. */
type ResumeLineId = `L${number}`;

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

// ---------- jobs (job list read model) ----------

/**
 * Each catalog job's list facts and analysis, copied from job-catalog's `JobChanged` and
 * job-analysis's `JobAnalysisChanged` events; either event may create the row. Each half is
 * replaced only by a higher revision of its own, so late or repeated events never regress it.
 * Posting columns are NULL until the first `JobChanged`; such rows are not listed.
 */
export const jobs = schema.table(
  "jobs",
  {
    /** Catalog job ID, e.g. "djinni:853571". */
    jobId: text("job_id").primaryKey(),
    /** The catalog job's revision the posting facts are as of; NULL before the first `JobChanged`. */
    postingRevision: bigint("posting_revision", { mode: "number" }),
    title: text("title"),
    company: text("company"),
    url: text("url"),
    datePosted: timestamp("date_posted", { withTimezone: true }),
    lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }),
    offline: boolean("offline"),
    salary: jsonb("salary").$type<SalaryColumn>(),
    employmentType: text("employment_type").$type<EmploymentType>(),
    locationTypes: text("location_types").$type<LocationType>().array(),
    candidateCountries: text("candidate_countries").array(),
    /** The job analysis's revision `structured` and `job_classifiers` are as of; NULL before the first `JobAnalysisChanged`. */
    analysisRevision: bigint("analysis_revision", { mode: "number" }),
    /** resume-match `StructuredJob`; NULL until extracted. */
    structured: jsonb("structured").$type<StructuredJobColumn>(),
    /** Job classifier results by classifier id; shapes owned by `classify`. */
    jobClassifiers: jsonb("job_classifiers")
      .$type<JobClassifierResultsColumn>()
      .notNull()
      .default({}),
    /**
     * When matching was dispatched for every saver of the structured job
     * (`MatchingTriggers.fanOutMatching`); NULL until then, so an interrupted fan-out is restarted by the next analysis event.
     */
    matchingFannedOutAt: timestamp("matching_fanned_out_at", { withTimezone: true }),
  },
  // Newest-first job list order and its keyset, over listed rows only.
  (t) => [
    index("jobs_date_posted_job_id_idx")
      .on(t.datePosted.desc().nullsFirst(), t.jobId)
      .where(sql`${t.postingRevision} is not null`),
  ],
);

// ---------- profile jobs (triage; stages are app-level, see Stage) ----------

/**
 * One job in a user's job list: the user's triage, shared by all their resumes. Added when the
 * job is saved to the list, e.g. by import or recompute; deleting a resume keeps it.
 * stage NULL     => untriaged (inbox).
 * archived_at set => archived; out of the inbox, kept everywhere else. Setting any stage, or none, clears it.
 * trashed_at set => in the trash; never hard-delete, or the job resurfaces.
 * deleted_at set => deleted from the trash; hidden everywhere, kept so imports do not re-add it.
 */
export const profileJobs = schema.table(
  "profile_jobs",
  {
    profileId: uuid("profile_id").notNull(),
    jobId: text("job_id").notNull(),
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
  (t) => [
    primaryKey({ columns: [t.profileId, t.jobId] }),
    // shortcut: no trigram index for job list search; add pg_trgm once a profile exceeds ~20k jobs.
    index("profile_jobs_listed_idx")
      .on(t.profileId)
      .where(sql`${t.deletedAt} is null`),
  ],
);

// ---------- resume version jobs (matches) ----------

/**
 * One match per row: a resume version's criterion assessments and classifier results for a job.
 */
export const resumeVersionJobs = schema.table(
  "resume_version_jobs",
  {
    resumeVersionId: text("resume_version_id").notNull(),
    jobId: text("job_id").notNull(),
    /** See {@link AssessmentStatus}. */
    assessmentStatus: text("assessment_status").$type<AssessmentStatus>().notNull(),
    /** resume-match `CriterionAssessment[]`: one entry per job criterion, in job order; no overall score; NULL while not stored, including during and after a failed recompute. */
    criterionAssessments: jsonb("criterion_assessments").$type<readonly CriterionAssessment[]>(),
    /** Month the criterion assessments are as of, "YYYY-MM": current roles' durations count up to it. NULL while assessments are not stored. */
    assessedAsOf: text("assessed_as_of"),
    /** resume-match match classifier results by classifier id; shapes owned by `classify`. */
    classifierResults: jsonb("classifier_results").$type<MatchClassifierResultsColumn>(),
    /*
     * Criterion counts by importance and assessment, written with `criterion_assessments` in the
     * same statement; NULL exactly when assessments are not stored.
     */
    requiredMet: integer("required_met"),
    requiredNotMet: integer("required_not_met"),
    requiredUnknown: integer("required_unknown"),
    preferredMet: integer("preferred_met"),
    preferredNotMet: integer("preferred_not_met"),
    preferredUnknown: integer("preferred_unknown"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.resumeVersionId, t.jobId] }),
    // Job list scope, best match and match reads by job.
    // shortcut: no INCLUDE (assessment_status), Drizzle cannot express it; add by hand if counts need index-only scans.
    index("resume_version_jobs_job_id_idx").on(t.jobId, t.resumeVersionId),
  ],
);

// ---------- labels (user tags) ----------

/**
 * A profile's label. Flat for now; nesting (parent_id → labels.id) is a planned feature, add as
 * nullable column.
 */
export const labels = schema.table("labels", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileId: uuid("profile_id").notNull(),
  name: text("name").notNull(),
  color: text("color"),
  createdAt: createdAt(),
});

/** Labels on a profile job. */
export const profileJobLabels = schema.table(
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
    // Label folders and label counts.
    index("profile_job_labels_label_idx").on(t.profileId, t.labelId, t.jobId),
    foreignKey({
      name: "profile_job_labels_profile_job_fk",
      columns: [t.profileId, t.jobId],
      foreignColumns: [profileJobs.profileId, profileJobs.jobId],
    }).onDelete("cascade"),
  ],
);
