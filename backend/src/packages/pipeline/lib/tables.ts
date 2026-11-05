/**
 * Pipeline's tables, in the `pipeline` Postgres schema; private to pipeline. Data derived by
 * processing. Postings, profiles and resume versions are referenced by ID only, without
 * foreign keys: other modules own them.
 */
import {
  bigint,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const schema = pgSchema("pipeline");

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------- enums (TS-only; stored as text, not enforced in DB) ----------

/** Analysis status: processing until the structured resume is stored, then ready; failed when analysis ended without it. */
type AnalysisStatus = "processing" | "ready" | "failed";

/** Assessment status: processing from when matching starts, ready once the criterion assessments
 * are stored, or failed when matching ended without them; a retry starts processing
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

// ---------- job analyses ----------

/** A posting's analysis: its structured job and job classifier results, computed from the job's Markdown. */
export const jobAnalyses = schema.table("job_analyses", {
  /** Posting job ID, e.g. "djinni:853571". */
  jobId: text("job_id").primaryKey(),
  /** resume-match `StructuredJob`: criterions and evidence; NULL = not computed yet. */
  structured: jsonb("structured").$type<StructuredJobColumn>(),
  /** Job classifier results by classifier ID. */
  classifierResults: jsonb("classifier_results")
    .$type<JobClassifierResultsColumn>()
    .notNull()
    .default({}),
  /** Incremented by every write in the same statement; orders `JobAnalysisChanged` events per job. */
  revision: bigint("revision", { mode: "number" }).notNull().default(1),
  createdAt: createdAt(),
});

// ---------- resume analyses ----------

/** A resume version's analysis: its structured resume, computed from the version's Markdown. */
export const resumeAnalyses = schema.table(
  "resume_analyses",
  {
    /** Profile resume version ID. */
    resumeVersionId: text("resume_version_id").primaryKey(),
    /** Owner, copied from `ResumeVersionAdded`. */
    profileId: uuid("profile_id").notNull(),
    /** See {@link AnalysisStatus}. */
    status: text("status").$type<AnalysisStatus>().notNull(),
    /** resume-match `StructuredResume`; NULL until ready. */
    structured: jsonb("structured").$type<StructuredResumeColumn>(),
    createdAt: createdAt(),
  },
  // A profile's resume analyses.
  (t) => [index("resume_analyses_profile_id_idx").on(t.profileId, t.resumeVersionId)],
);

// ---------- matches ----------

/**
 * One match per row: a resume version's criterion assessments and classifier results for a job.
 * Inserted (processing) when matching starts, once the job has its structured job and the resume
 * version is ready.
 */
export const matches = schema.table(
  "matches",
  {
    resumeVersionId: text("resume_version_id").notNull(),
    jobId: text("job_id").notNull(),
    /** The resume version's owner; carried in `MatchChanged`. */
    profileId: uuid("profile_id").notNull(),
    /** See {@link AssessmentStatus}. */
    assessmentStatus: text("assessment_status").$type<AssessmentStatus>().notNull(),
    /** resume-match `CriterionAssessment[]`: one entry per job criterion, in job order; no overall score; NULL while not stored. */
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
    /** Incremented by every write in the same statement; orders `MatchChanged` events per match. */
    revision: bigint("revision", { mode: "number" }).notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.resumeVersionId, t.jobId] }),
    // A job's matches (job detail, recovery); the PK serves a resume's.
    index("matches_job_id_idx").on(t.jobId, t.resumeVersionId),
  ],
);

// ---------- import log ----------

/**
 * That a profile imported a job: the pipeline's matching scope. Matching starts on import, when the
 * job's structured job is stored, or when a resume becomes ready, once both inputs exist.
 * shortcut: deleting a job from the job list keeps its import, so a later resume version is still
 * matched against it (paid calls; hidden on read); revisit once that cost matters.
 */
export const importLog = schema.table(
  "import_log",
  {
    profileId: uuid("profile_id").notNull(),
    jobId: text("job_id").notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // A profile's imported jobs (resume version analyzed).
    primaryKey({ columns: [t.profileId, t.jobId] }),
    // A job's importers, keyset by profile (job structured).
    index("import_log_job_id_profile_id_idx").on(t.jobId, t.profileId),
  ],
);

// Import batches (progress per URL): Restate state of the `JobImports` object, not a table.
