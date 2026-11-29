/**
 * Job-list's tables, in the `job_list` Postgres schema; private to job-list. Profiles, resume
 * versions and postings are referenced by ID only, without foreign keys: other modules own them.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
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

export const schema = pgSchema("job_list");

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

/** What an artifact records. Never rename stored values. */
type ArtifactKind = "note" | "message" | "transcript";

/** A message artifact's direction; NULL on other kinds. */
type MessageDirection = "sent" | "received";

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

/** Assessment status as pipeline reports it in `MatchChanged`. */
type AssessmentStatus = "processing" | "ready" | "failed";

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

// ---------- jobs (job list read model) ----------

/**
 * Each imported job's list facts and job classifier results, copied from pipeline's `JobImported`
 * and `JobAnalysisChanged` events; either event may create the row. Each half is replaced only by
 * a higher revision of its own, so late or repeated events never regress it. Posting columns are
 * NULL until the first `JobImported`; such rows are not listed.
 */
export const jobs = schema.table(
  "jobs",
  {
    /** Job ID, e.g. "djinni:853571". */
    jobId: text("job_id").primaryKey(),
    /** The posting's revision the posting facts are as of; NULL before the first `JobImported`. */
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
    /** The job analysis's revision `job_classifiers` is as of; NULL before the first `JobAnalysisChanged`. */
    analysisRevision: bigint("analysis_revision", { mode: "number" }),
    /** Job classifier results by classifier id; shapes owned by `classify`. */
    jobClassifiers: jsonb("job_classifiers")
      .$type<JobClassifierResultsColumn>()
      .notNull()
      .default({}),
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
 * job is imported (pipeline's `JobImported`); deleting a resume keeps it.
 * stage NULL     => untriaged (inbox).
 * <stage>_at     => when the job last moved to that stage; kept when the stage moves on.
 * archived_at set => archived; out of the inbox, kept everywhere else. Setting any stage, or none, clears it.
 * trashed_at set => in the trash; never hard-delete, or the job resurfaces.
 * deleted_at set => deleted from the trash; hidden everywhere, kept so imports do not re-add it;
 *                   its artifacts are kept too, unreachable.
 */
export const entries = schema.table(
  "entries",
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
    interviewingAt: timestamp("interviewing_at", { withTimezone: true }),
    offerAt: timestamp("offer_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    /** The resume version the user applied with (profile-owned ID, no FK); NULL when not recorded. */
    appliedResumeVersionId: text("applied_resume_version_id"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.profileId, t.jobId] }),
    // shortcut: no trigram index for job list search; add pg_trgm once a profile exceeds ~20k jobs.
    index("entries_listed_idx")
      .on(t.profileId)
      .where(sql`${t.deletedAt} is null`),
  ],
);

// ---------- match list items (copy) ----------

/**
 * Each match's list facts, copied from pipeline's `MatchChanged`: status (resume scope), as-of
 * month, criterion counts and match classifier results (best-match order: match score from
 * cv-relevance and seniority-fit).
 * Rows of deleted resumes stay; every list query filters to the profile's live resume versions
 * (from profile) in SQL, before counting, ranking and paging. Replaced only by a higher revision.
 */
export const matchListItems = schema.table(
  "match_list_items",
  {
    resumeVersionId: text("resume_version_id").notNull(),
    jobId: text("job_id").notNull(),
    /** The resume version's owner, from `MatchChanged`. */
    profileId: uuid("profile_id").notNull(),
    /** The match's revision these facts are as of. */
    revision: bigint("revision", { mode: "number" }).notNull(),
    /** NULL until an assessment is requested. */
    assessmentStatus: text("assessment_status").$type<AssessmentStatus>(),
    /** Criterion counts by importance and assessment; NULL exactly when assessments are not stored. */
    requiredMet: integer("required_met"),
    requiredNotMet: integer("required_not_met"),
    requiredUnknown: integer("required_unknown"),
    preferredMet: integer("preferred_met"),
    preferredNotMet: integer("preferred_not_met"),
    preferredUnknown: integer("preferred_unknown"),
    /** Month the assessments are as of, "YYYY-MM"; NULL while absent. */
    assessedAsOf: text("assessed_as_of"),
    /** Match classifier results by classifier id; best match sorts by a score from `cv-relevance` and `seniority-fit`. */
    classifierResults: jsonb("classifier_results")
      .$type<MatchClassifierResultsColumn>()
      .notNull()
      .default({}),
  },
  (t) => [
    primaryKey({ columns: [t.resumeVersionId, t.jobId] }),
    // Job list scope, best match and match reads by job.
    index("match_list_items_job_id_idx").on(t.jobId, t.resumeVersionId),
    // Best match: a profile's matches by job.
    index("match_list_items_profile_id_job_id_idx").on(t.profileId, t.jobId),
  ],
);

// ---------- labels (user tags) ----------

/** A profile's label. Flat; planned nesting adds a nullable `parent_id` → `labels.id`. */
export const labels = schema.table("labels", {
  id: uuid("id").primaryKey(),
  profileId: uuid("profile_id").notNull(),
  name: text("name").notNull(),
  color: text("color").notNull(),
  createdAt: createdAt(),
});

/** Labels on a profile job. */
export const entryLabels = schema.table(
  "entry_labels",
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
    index("entry_labels_label_idx").on(t.profileId, t.labelId, t.jobId),
    foreignKey({
      name: "entry_labels_entry_fk",
      columns: [t.profileId, t.jobId],
      foreignColumns: [entries.profileId, entries.jobId],
    }).onDelete("cascade"),
  ],
);

// ---------- artifacts (part of the entry, not triage) ----------

/**
 * A user's artifact on one job list entry: a note, a message (with its direction) or a
 * transcript. Hard-deleted on its own; a deleted entry's artifacts are kept, like its triage, but
 * never read or changed.
 */
export const artifacts = schema.table(
  "artifacts",
  {
    profileId: uuid("profile_id").notNull(),
    /** Browser-generated UUID, unique per profile; repeated creation with it is idempotent. */
    id: uuid("id").notNull(),
    jobId: text("job_id").notNull(),
    kind: text("kind").$type<ArtifactKind>().notNull(),
    /** Set exactly on messages (app-enforced). */
    direction: text("direction").$type<MessageDirection>(),
    title: text("title"),
    /** Markdown. */
    body: text("body").notNull(),
    /** The day it happened; NULL when unknown. */
    date: date("date", { mode: "string" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Per profile: another user's ID behaves exactly like an unused one.
    primaryKey({ columns: [t.profileId, t.id] }),
    // An entry's artifacts and the list's artifact counts.
    index("artifacts_entry_idx").on(t.profileId, t.jobId),
    foreignKey({
      name: "artifacts_entry_fk",
      columns: [t.profileId, t.jobId],
      foreignColumns: [entries.profileId, entries.jobId],
    }).onDelete("cascade"),
  ],
);
