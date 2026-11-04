/**
 * Persistence of job-search's tables: jobs (catalog job facts and analysis), profile_jobs, resume_version_jobs,
 * labels and profile_job_labels.
 */
export * as JobSearchStore from "./store";

import { createHash } from "node:crypto";

import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import {
  type JobClassifierResults,
  jobClassifierResultsSchema,
  type MatchClassifierId,
  type MatchClassifierResults,
} from "#packages/classify/schema";
import { Database, isDatabaseError } from "#packages/db/service";
import type { JobAnalysisChanged } from "#packages/job-analysis/schema";
import type { JobChanged } from "#packages/job-catalog/schema";
import {
  type CriterionAssessment,
  criterionAssessmentSchema,
} from "#packages/matching-core/schema";
import {
  type ProfileId,
  profileIdSchema,
  type ResumeVersionId,
  resumeVersionIdSchema,
} from "#packages/profile/schema";
import {
  type JobId,
  jobIdSchema,
  type StructuredJob,
  structuredJobSchema,
} from "#packages/structured-job/schema";

import {
  type DeleteJobsInput,
  type DeleteJobsOutput,
  type EmptyTrashInput,
  InvalidCursor,
  type JobListCounts,
  type JobListCursor,
  jobListCursorSchema,
  type JobListFolder,
  type JobListJob,
  jobListJobSchema,
  type JobListSort,
  type ListJobEntriesInput,
  JobNotInJobList,
  type JobListMatch,
  type Label,
  LabelNotFound,
  labelSchema,
  type MatchStatus,
  type SetJobLabelInput,
  type SetJobLabelOutput,
  type SetJobNoteInput,
  type SetJobNoteOutput,
  type SetJobSeenInput,
  type SetJobSeenOutput,
  type SetJobStageInput,
  type SetJobStageOutput,
  type SetJobStarredInput,
  type SetJobStarredOutput,
  type SetJobArchivedInput,
  type SetJobArchivedOutput,
  type SetJobTrashedInput,
  type SetJobTrashedOutput,
  type Stage,
  stageSchema,
} from "../schema";
import { jobs, labels, profileJobLabels, profileJobs, resumeVersionJobs } from "./tables";

/**
 * A match's criterion assessments and the month ("YYYY-MM") they are as of; stored
 * whole or absent.
 */
type DatedCriterionAssessments = {
  asOf: string;
  criterionAssessments: readonly CriterionAssessment[];
};

/** Criterion counts by importance and assessment, as the job list shows them. */
type MatchSummary = NonNullable<JobListMatch["summary"]>;

/** The summary columns, all NULL while criterion assessments are not stored. */
const summaryColumns = (summary: MatchSummary | null) => ({
  requiredMet: summary?.required.met ?? null,
  requiredNotMet: summary?.required.not_met ?? null,
  requiredUnknown: summary?.required.unknown ?? null,
  preferredMet: summary?.preferred.met ?? null,
  preferredNotMet: summary?.preferred.not_met ?? null,
  preferredUnknown: summary?.preferred.unknown ?? null,
});

/**
 * A stored match: a resume version's criterion assessments against one job, once stored, and its
 * match classifier results.
 */
interface Match {
  assessments?: DatedCriterionAssessments;
  classifierResults: MatchClassifierResults;
}

/** A profile's job list entry: its triage fields, without job facts. */
export interface StoredJobEntry {
  jobId: JobId;
  seenAt: DateTime.Utc | null;
  stage: Stage | null;
  stageChangedAt: DateTime.Utc | null;
  archivedAt: DateTime.Utc | null;
  trashedAt: DateTime.Utc | null;
  starredAt: DateTime.Utc | null;
  appliedAt: DateTime.Utc | null;
  note: string | null;
}

/** A stored match as the job list shows it: status, summary and classifier results. */
export interface StoredMatchSummary {
  jobId: JobId;
  resumeVersionId: ResumeVersionId;
  status: MatchStatus;
  asOf: string | null;
  summary: JobListMatch["summary"];
  classifiers: MatchClassifierResults;
}

/**
 * Which job list page to read. `scope`: the versions whose jobs are listed (jobs with a match of
 * one); undefined lists every job. Best match scores by the scope's versions, else `readyVersionIds`.
 */
export interface JobListPageQuery extends Pick<
  ListJobEntriesInput,
  "folder" | "sort" | "resumeId" | "query" | "cursor" | "limit" | "counts"
> {
  readyVersionIds: ReadonlyArray<ResumeVersionId>;
  scope: ReadonlyArray<ResumeVersionId> | undefined;
}

/** One listed job: triage, list facts, labels and the ready versions' matches. */
export interface StoredListedJob extends StoredJobEntry {
  job: JobListJob;
  jobClassifiers: JobClassifierResults;
  labelIds: ReadonlyArray<Label["id"]>;
  matches: ReadonlyArray<StoredMatchSummary>;
}

/** A job list page; counts per version instead of per resume. */
export interface StoredJobListPage {
  items: ReadonlyArray<StoredListedJob>;
  next: JobListCursor | null;
  total: number | null;
  counts:
    | (Omit<JobListCounts, "resumes"> & {
        resumes: ReadonlyArray<{
          resumeVersionId: ResumeVersionId;
          total: number;
        }>;
      })
    | null;
}

/** A stored match as the match read shows it. */
export interface StoredMatchStatus {
  jobId: JobId;
  resumeVersionId: ResumeVersionId;
  status: MatchStatus;
  asOf: string | null;
  criterionAssessments: readonly CriterionAssessment[] | null;
  classifiers: MatchClassifierResults;
}

/**
 * Persistence of job-search's tables: `profile_jobs` (job list entries and triage),
 * `resume_version_jobs` (matches), `labels` and `profile_job_labels`. Profiles, resumes and jobs
 * are read by callers from their owners. Database failures are defects; methods fail only with
 * the domain errors in `../schema`.
 */
export interface Interface {
  /**
   * Stores the event's posting facts, unless the stored copy has the same or a higher posting
   * revision, so repeated and out-of-order events never regress it; analysis columns are untouched.
   */
  readonly saveJobPosting: (event: JobChanged) => Effect.Effect<void>;
  /**
   * Stores the event's analysis, unless the stored copy has the same or a higher analysis
   * revision; posting columns are untouched.
   */
  readonly saveJobAnalysis: (event: JobAnalysisChanged) => Effect.Effect<void>;
  /** Whether the job copy has its structured job and its matching fan-out has not completed. */
  readonly needsMatchingFanOut: (jobId: JobId) => Effect.Effect<boolean>;
  /** Records that the job's matching fan-out completed; later savers are matched by `saveJob`. */
  readonly markMatchingFannedOut: (jobId: JobId) => Effect.Effect<void>;
  /**
   * Up to `limit` profiles with the job saved (not deleted, trashed included), by profile ID,
   * after `afterProfileId` when given (keyset).
   */
  readonly listJobSavers: (
    jobId: JobId,
    afterProfileId: ProfileId | null,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<ProfileId>>;
  /** The job copy's structured job and job classifier results; empty while not analyzed. */
  readonly findJobAnalysis: (
    jobId: JobId,
  ) => Effect.Effect<{ structured: StructuredJob | null; jobClassifiers: JobClassifierResults }>;
  /** Lists only this profile's labels, oldest first; legacy colorless labels display as zinc. */
  readonly listLabels: (profileId: ProfileId) => Effect.Effect<ReadonlyArray<Label>>;
  /**
   * Saves the job to the profile's job list unless an entry exists; never changes an existing
   * entry, so triage, trash and deletion are kept. Whether the entry is active (not deleted;
   * trashed counts as active), and whether the job copy has its structured job, read after any
   * concurrent {@link Interface.saveJobAnalysis} committed: one of the two sees the other's write.
   */
  readonly saveJob: (
    profileId: ProfileId,
    jobId: JobId,
  ) => Effect.Effect<{ active: boolean; structured: boolean }>;
  /** The profile's saved jobs that are not deleted (trashed included) and have a structured job. */
  readonly listStructuredSavedJobIds: (profileId: ProfileId) => Effect.Effect<ReadonlyArray<JobId>>;
  /** Creates a label under the profile. */
  readonly createLabel: (
    profileId: ProfileId,
    label: Pick<Label, "name" | "color">,
  ) => Effect.Effect<Label>;
  /**
   * The profile's non-deleted job list entry for the job with its label IDs, oldest added first;
   * undefined when absent.
   */
  readonly findJobEntry: (
    profileId: ProfileId,
    jobId: JobId,
  ) => Effect.Effect<(StoredJobEntry & { labelIds: ReadonlyArray<Label["id"]> }) | undefined>;
  /**
   * From one repeatable-read snapshot: a page of the profile's listed jobs (non-deleted entries
   * with a job copy), the page's total on first pages and, when requested, its counts.
   */
  readonly findJobListPage: (
    profileId: ProfileId,
    page: JobListPageQuery,
  ) => Effect.Effect<StoredJobListPage, InvalidCursor>;
  /** The stored matches of `resumeVersionIds` against `jobIds`; empty when either is empty. */
  readonly findMatches: (
    resumeVersionIds: ReadonlyArray<ResumeVersionId>,
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<StoredMatchSummary>>;
  /** The version's match for a job in the profile's non-deleted job list; undefined otherwise. */
  readonly findListedMatch: (
    profileId: ProfileId,
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<StoredMatchStatus | undefined>;
  /** Atomically edits one owned label on locked profile jobs; repeats retain membership timestamps. */
  readonly saveJobLabel: (
    profileId: ProfileId,
    input: SetJobLabelInput,
  ) => Effect.Effect<SetJobLabelOutput, JobNotInJobList | LabelNotFound>;
  /** Sets only seen state on locked entries, preserving an existing seen time. */
  readonly saveJobSeen: (
    profileId: ProfileId,
    input: SetJobSeenInput,
  ) => Effect.Effect<SetJobSeenOutput, JobNotInJobList>;
  /** Every call unarchives; a stage transition also changes its time and seen state. */
  readonly saveJobStage: (
    profileId: ProfileId,
    input: SetJobStageInput,
  ) => Effect.Effect<SetJobStageOutput, JobNotInJobList>;
  /** Sets only star state, retaining the first time while the star remains set. */
  readonly saveJobStarred: (
    profileId: ProfileId,
    input: SetJobStarredInput,
  ) => Effect.Effect<SetJobStarredOutput, JobNotInJobList>;
  /** Archiving and unarchiving also mark seen, without replacing timestamps already present. */
  readonly saveJobArchived: (
    profileId: ProfileId,
    input: SetJobArchivedInput,
  ) => Effect.Effect<SetJobArchivedOutput, JobNotInJobList>;
  /** Moving to trash and restoring also mark seen, without replacing timestamps already present. */
  readonly saveJobTrashed: (
    profileId: ProfileId,
    input: SetJobTrashedInput,
  ) => Effect.Effect<SetJobTrashedOutput, JobNotInJobList>;
  /**
   * Marks the profile's trashed entries deleted, all of them or only `jobIds`; entries outside the
   * trash or already deleted are ignored. Returns the newly deleted jobs.
   */
  readonly deleteTrashedJobs: (
    profileId: ProfileId,
    input: Pick<DeleteJobsInput, "jobIds"> | Pick<EmptyTrashInput, never>,
  ) => Effect.Effect<DeleteJobsOutput>;
  /** Stores one private note without modifying any timestamps or other fields. */
  readonly saveJobNote: (
    profileId: ProfileId,
    input: SetJobNoteInput,
  ) => Effect.Effect<SetJobNoteOutput, JobNotInJobList>;
  /** The version's stored match for the job; undefined when none is stored. */
  readonly findStoredMatch: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<Match | undefined>;
  /**
   * Marks matching as started: stores the version's match for the job as processing, or makes a
   * failed match processing again. Stored criterion assessments keep the match ready, unless
   * `recompute`, which removes them; match classifier results are kept.
   */
  readonly startMatching: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
    options: { recompute: boolean },
  ) => Effect.Effect<void>;
  /**
   * Stores the criterion assessments with their summary and makes the match ready, unless
   * assessments are stored: the stored ones win.
   */
  readonly storeCriterionAssessments: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
    assessments: DatedCriterionAssessments & { summary: MatchSummary },
  ) => Effect.Effect<void>;
  /**
   * Marks matching as ended without criterion assessments: failed, unless assessments are stored,
   * which keep the match ready.
   */
  readonly markMatchingFailed: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<void>;
  /**
   * Stores one match classifier result, storing the match as processing when absent; the
   * assessment status is otherwise kept. A stored result wins, unless `replace`.
   */
  readonly storeClassifierResult: <K extends MatchClassifierId>(
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
    classifier: K,
    result: NonNullable<MatchClassifierResults[K]>,
    options: { replace: boolean },
  ) => Effect.Effect<void>;
}

/** Job-search persistence; transactions and SQL representations stay in this file. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-search/JobSearchStore",
) {}

/** The store backed by the database. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;

    const labelColumns = {
      id: labels.id,
      name: labels.name,
      color: labels.color,
    };

    type JobActionTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

    /**
     * Lock the user's job list entries before writing. Stable lock order prevents overlapping bulk
     * requests from deadlocking.
     */
    function withJobEntries<T, E>(
      profileId: ProfileId,
      input: Pick<SetJobSeenInput, "jobIds">,
      save: (
        tx: JobActionTransaction,
        entries: ReturnType<typeof entriesOf>,
        profileId: ProfileId,
      ) => Effect.Effect<T, E>,
    ) {
      const jobIds = [...new Set(input.jobIds)];
      return db
        .transaction((tx) =>
          Effect.gen(function* () {
            const entries = entriesOf(profileId, jobIds);
            const locked = yield* tx
              .select({ jobId: profileJobs.jobId })
              .from(profileJobs)
              .where(entries)
              .orderBy(asc(profileJobs.jobId))
              .for("update");
            if (locked.length !== jobIds.length) return yield* new JobNotInJobList();
            return yield* save(tx, entries, profileId);
          }),
        )
        .pipe(Effect.catchIf(isDatabaseError, Effect.die));
    }

    /** The profile's job list entries for these jobs; deleted entries are not in the list. */
    function entriesOf(profileId: ProfileId, jobIds: ReadonlyArray<JobId>) {
      return and(
        eq(profileJobs.profileId, profileId),
        inArray(profileJobs.jobId, jobIds),
        isNull(profileJobs.deletedAt),
      );
    }

    /*
     * These writes own the assessment status: processing before criterion assessments, ready once
     * they are stored, failed when matching ends without them. Stored assessments keep the match
     * ready until recompute starts. They never touch the job list.
     */
    const matchKey = (resumeVersionId: ResumeVersionId, jobId: JobId) =>
      and(
        eq(resumeVersionJobs.resumeVersionId, resumeVersionId),
        eq(resumeVersionJobs.jobId, jobId),
      );

    /** No criterion assessments are stored on the match. */
    const assessmentsAbsent = sql`${resumeVersionJobs.criterionAssessments} is null`;

    const matchColumns = {
      jobId: resumeVersionJobs.jobId,
      resumeVersionId: resumeVersionJobs.resumeVersionId,
      status: resumeVersionJobs.assessmentStatus,
      asOf: resumeVersionJobs.assessedAsOf,
      criterionAssessments: resumeVersionJobs.criterionAssessments,
      classifiers: resumeVersionJobs.classifierResults,
    };
    const decodeMatch = Effect.fnUntraced(function* (row: {
      jobId: string;
      resumeVersionId: string;
      status: MatchStatus;
      asOf: string | null;
      criterionAssessments: unknown;
      classifiers: MatchClassifierResults | null;
    }) {
      return {
        ...row,
        jobId: yield* decodeJobId(row.jobId),
        resumeVersionId: yield* decodeResumeVersionId(row.resumeVersionId),
        criterionAssessments:
          row.criterionAssessments === null
            ? null
            : yield* decodeCriterionAssessments(row.criterionAssessments),
        classifiers: row.classifiers ?? {},
      };
    });
    const entryColumns = {
      jobId: profileJobs.jobId,
      seenAt: profileJobs.seenAt,
      stage: profileJobs.stage,
      stageChangedAt: profileJobs.stageChangedAt,
      archivedAt: profileJobs.archivedAt,
      trashedAt: profileJobs.trashedAt,
      starredAt: profileJobs.starredAt,
      appliedAt: profileJobs.appliedAt,
      note: profileJobs.note,
    };
    const decodeEntry = Effect.fnUntraced(function* (row: {
      jobId: string;
      seenAt: Date | null;
      stage: Stage | null;
      stageChangedAt: Date | null;
      archivedAt: Date | null;
      trashedAt: Date | null;
      starredAt: Date | null;
      appliedAt: Date | null;
      note: string | null;
    }) {
      return {
        ...row,
        jobId: yield* decodeJobId(row.jobId),
        seenAt: nullableDateTime(row.seenAt),
        stageChangedAt: nullableDateTime(row.stageChangedAt),
        archivedAt: nullableDateTime(row.archivedAt),
        trashedAt: nullableDateTime(row.trashedAt),
        starredAt: nullableDateTime(row.starredAt),
        appliedAt: nullableDateTime(row.appliedAt),
      };
    });

    type Reader = Pick<typeof db, "select">;

    /** Each job's label IDs in the profile, oldest added first. */
    const findLabelIds = Effect.fnUntraced(function* (
      reader: Reader,
      profileId: ProfileId,
      jobIds: ReadonlyArray<JobId>,
    ) {
      const byJob = new Map<JobId, Label["id"][]>();
      if (jobIds.length === 0) return byJob;
      const rows = yield* reader
        .select({
          jobId: profileJobLabels.jobId,
          labelId: profileJobLabels.labelId,
        })
        .from(profileJobLabels)
        .innerJoin(labels, eq(labels.id, profileJobLabels.labelId))
        .where(
          and(
            eq(profileJobLabels.profileId, profileId),
            inArray(profileJobLabels.jobId, [...jobIds]),
            eq(labels.profileId, profileId),
          ),
        )
        .orderBy(asc(profileJobLabels.addedAt), asc(profileJobLabels.labelId));
      for (const row of rows) {
        const jobId = yield* decodeJobId(row.jobId);
        byJob.set(jobId, [...(byJob.get(jobId) ?? []), yield* decodeLabelId(row.labelId)]);
      }
      return byJob;
    });

    /** The versions' stored matches for the jobs, with their stored summaries. */
    const findMatchSummaries = Effect.fnUntraced(function* (
      reader: Reader,
      resumeVersionIds: ReadonlyArray<ResumeVersionId>,
      jobIds: ReadonlyArray<JobId>,
    ) {
      if (resumeVersionIds.length === 0 || jobIds.length === 0) return [];
      const rows = yield* reader
        .select({
          jobId: resumeVersionJobs.jobId,
          resumeVersionId: resumeVersionJobs.resumeVersionId,
          status: resumeVersionJobs.assessmentStatus,
          asOf: resumeVersionJobs.assessedAsOf,
          classifiers: resumeVersionJobs.classifierResults,
          requiredMet: resumeVersionJobs.requiredMet,
          requiredNotMet: resumeVersionJobs.requiredNotMet,
          requiredUnknown: resumeVersionJobs.requiredUnknown,
          preferredMet: resumeVersionJobs.preferredMet,
          preferredNotMet: resumeVersionJobs.preferredNotMet,
          preferredUnknown: resumeVersionJobs.preferredUnknown,
        })
        .from(resumeVersionJobs)
        .where(
          and(
            inArray(resumeVersionJobs.resumeVersionId, [...resumeVersionIds]),
            inArray(resumeVersionJobs.jobId, [...jobIds]),
          ),
        );
      return yield* Effect.forEach(rows, (row) =>
        Effect.gen(function* (): Effect.fn.Return<StoredMatchSummary> {
          return {
            jobId: yield* decodeJobId(row.jobId),
            resumeVersionId: yield* decodeResumeVersionId(row.resumeVersionId),
            status: row.status,
            asOf: row.asOf,
            summary: yield* summaryOf(row),
            classifiers: row.classifiers ?? {},
          };
        }),
      );
    });

    return Service.of({
      saveJobPosting: Effect.fn("saveJobPosting")(function* ({ jobId, revision, job }) {
        const posting = {
          postingRevision: revision,
          title: job.title,
          company: job.company,
          url: job.url.href,
          datePosted: DateTime.toDateUtc(job.datePosted),
          lastFetchedAt: DateTime.toDateUtc(job.lastFetchedAt),
          offline: job.offline,
          salary: job.salary,
          employmentType: job.employmentType,
          locationTypes: [...job.locationTypes],
          candidateCountries: [...job.candidateCountries],
        };
        yield* db
          .insert(jobs)
          .values({ jobId, ...posting })
          .onConflictDoUpdate({
            target: jobs.jobId,
            set: posting,
            setWhere: sql`${jobs.postingRevision} is null or excluded.posting_revision > ${jobs.postingRevision}`,
          });
      }, Effect.orDie),
      saveJobAnalysis: Effect.fn("saveJobAnalysis")(function* ({
        jobId,
        revision,
        structured,
        classifiers,
      }) {
        const analysis = { analysisRevision: revision, structured, jobClassifiers: classifiers };
        yield* db
          .insert(jobs)
          .values({ jobId, ...analysis })
          .onConflictDoUpdate({
            target: jobs.jobId,
            set: analysis,
            setWhere: sql`${jobs.analysisRevision} is null or excluded.analysis_revision > ${jobs.analysisRevision}`,
          });
      }, Effect.orDie),
      needsMatchingFanOut: Effect.fn("needsMatchingFanOut")(function* (jobId) {
        const rows = yield* db
          .select({ jobId: jobs.jobId })
          .from(jobs)
          .where(
            and(
              eq(jobs.jobId, jobId),
              isNotNull(jobs.structured),
              isNull(jobs.matchingFannedOutAt),
            ),
          );
        return rows.length > 0;
      }, Effect.orDie),
      markMatchingFannedOut: Effect.fn("markMatchingFannedOut")(function* (jobId) {
        yield* db
          .update(jobs)
          .set({ matchingFannedOutAt: sql`coalesce(${jobs.matchingFannedOutAt}, now())` })
          .where(eq(jobs.jobId, jobId));
      }, Effect.orDie),
      listJobSavers: Effect.fn("listJobSavers")(function* (jobId, afterProfileId, limit) {
        const rows = yield* db
          .select({ profileId: profileJobs.profileId })
          .from(profileJobs)
          .where(
            and(
              eq(profileJobs.jobId, jobId),
              isNull(profileJobs.deletedAt),
              afterProfileId === null ? undefined : gt(profileJobs.profileId, afterProfileId),
            ),
          )
          .orderBy(asc(profileJobs.profileId))
          .limit(limit);
        return yield* Effect.forEach(rows, (row) => decodeProfileId(row.profileId));
      }, Effect.orDie),
      findJobAnalysis: Effect.fn("findJobAnalysis")(function* (jobId) {
        const [row] = yield* db
          .select({ structured: jobs.structured, jobClassifiers: jobs.jobClassifiers })
          .from(jobs)
          .where(eq(jobs.jobId, jobId));
        return {
          structured: row?.structured ? yield* decodeStructuredJob(row.structured) : null,
          jobClassifiers: row ? yield* decodeJobClassifiers(row.jobClassifiers) : {},
        };
      }, Effect.orDie),
      saveJob: Effect.fn("saveJob")(function* (profileId, jobId) {
        yield* db.insert(profileJobs).values({ profileId, jobId }).onConflictDoNothing();
        const active = yield* db
          .select({ jobId: profileJobs.jobId })
          .from(profileJobs)
          .where(entriesOf(profileId, [jobId]));
        // After the entry committed: the insert waits for a concurrent analysis insert of the copy,
        // the shared lock for a concurrent analysis update, so a missed entry is seen as structured.
        yield* db.insert(jobs).values({ jobId }).onConflictDoNothing();
        const [copy] = yield* db
          .select({ structured: sql<boolean>`${jobs.structured} is not null` })
          .from(jobs)
          .where(eq(jobs.jobId, jobId))
          .for("share");
        return { active: active.length > 0, structured: copy?.structured ?? false };
      }, Effect.orDie),
      listStructuredSavedJobIds: Effect.fn("listStructuredSavedJobIds")(function* (profileId) {
        const rows = yield* db
          .select({ jobId: profileJobs.jobId })
          .from(profileJobs)
          .innerJoin(jobs, eq(jobs.jobId, profileJobs.jobId))
          .where(
            and(
              eq(profileJobs.profileId, profileId),
              isNull(profileJobs.deletedAt),
              isNotNull(jobs.structured),
            ),
          );
        return yield* Effect.forEach(rows, (row) => decodeJobId(row.jobId));
      }, Effect.orDie),
      listLabels: Effect.fn("listLabels")(function* (profileId) {
        const rows = yield* db
          .select(labelColumns)
          .from(labels)
          .where(eq(labels.profileId, profileId))
          .orderBy(asc(labels.createdAt), asc(labels.id));
        // Cast: storage stores only label colors; the column type is looser.
        return yield* Effect.forEach(rows, (row) =>
          Effect.map(decodeLabelId(row.id), (id): Label => ({
            id,
            name: row.name,
            color: (row.color ?? "zinc") as Label["color"],
          })),
        );
      }, Effect.orDie),
      createLabel: Effect.fn("createLabel")(function* (profileId, { name, color }) {
        const [row] = yield* db
          .insert(labels)
          .values({ profileId, name, color })
          .returning(labelColumns);
        if (!row) return yield* Effect.die(new Error("Label insert returned no row"));
        return {
          id: yield* decodeLabelId(row.id),
          name: row.name,
          color,
        } satisfies Label;
      }, Effect.orDie),
      findJobEntry: Effect.fn("findJobEntry")(function* (profileId, jobId) {
        const [row] = yield* db
          .select(entryColumns)
          .from(profileJobs)
          .where(entriesOf(profileId, [jobId]));
        if (!row) return undefined;
        const labelIds = yield* findLabelIds(db, profileId, [jobId]);
        return {
          ...(yield* decodeEntry(row)),
          labelIds: labelIds.get(jobId) ?? [],
        };
      }, Effect.orDie),
      findJobListPage: Effect.fn("findJobListPage")(function* (profileId, page) {
        const filter = filterHash(page);
        const after =
          page.cursor === undefined
            ? undefined
            : yield* decodeCursor(page.cursor, page.sort, filter);
        const listed = and(eq(profileJobs.profileId, profileId), isNull(profileJobs.deletedAt));
        const versions = page.scope ?? page.readyVersionIds;
        const inScope =
          page.scope === undefined
            ? undefined
            : exists(
                db
                  .select({ one: sql`1` })
                  .from(scopeMatches)
                  .where(
                    and(
                      eq(scopeMatches.jobId, profileJobs.jobId),
                      inArray(scopeMatches.resumeVersionId, [...page.scope]),
                    ),
                  ),
              );
        const needle = page.query?.trim();
        const matchesQuery = needle
          ? or(ilike(jobs.title, likePattern(needle)), ilike(jobs.company, likePattern(needle)))
          : undefined;
        // Best CV relevance per job among the versions' matches, one grouped scan; null without one.
        const scores = db
          .select({
            jobId: scopeMatches.jobId,
            best: sql<
              number | null
            >`max((${scopeMatches.classifierResults}->'cv-relevance'->>'score')::double precision)`.as(
              "best",
            ),
          })
          .from(scopeMatches)
          .where(inArray(scopeMatches.resumeVersionId, [...versions]))
          .groupBy(scopeMatches.jobId)
          .as("scores");
        const score = sql`${scores.best}`;
        const dateKey = sql<string>`${jobs.datePosted}::text`;
        const afterDate = (key: readonly [string, string]) =>
          or(
            sql`${jobs.datePosted} < ${key[0]}::timestamptz`,
            and(sql`${jobs.datePosted} = ${key[0]}::timestamptz`, gt(jobs.jobId, key[1])),
          );
        const afterCursor =
          after === undefined
            ? undefined
            : after.length === 2
              ? afterDate(after)
              : after[0] === null
                ? and(sql`${score} is null`, afterDate([after[1], after[2]]))
                : or(
                    sql`${score} < ${after[0]}::double precision`,
                    and(
                      sql`${score} = ${after[0]}::double precision`,
                      afterDate([after[1], after[2]]),
                    ),
                    sql`${score} is null`,
                  );
        const inFolder = folderWhere(page.folder);
        const base = and(listed, inScope);

        return yield* db
          .transaction(
            (tx) =>
              Effect.gen(function* () {
                const listedJobs = tx
                  .select({
                    ...entryColumns,
                    ...jobFactColumns,
                    dateKey,
                    ...(page.sort === "best-match" && {
                      score: sql<string | null>`${score}::text`,
                    }),
                  })
                  .from(profileJobs)
                  .innerJoin(jobs, listedJobCopy)
                  .$dynamic();
                const rows = yield* (
                  page.sort === "best-match"
                    ? listedJobs.leftJoin(scores, eq(scores.jobId, profileJobs.jobId))
                    : listedJobs
                )
                  .where(and(base, inFolder, matchesQuery, afterCursor))
                  .orderBy(
                    ...(page.sort === "best-match" ? [sql`${score} desc nulls last`] : []),
                    desc(jobs.datePosted),
                    asc(jobs.jobId),
                  )
                  .limit(page.limit + 1);
                const pageRows = rows.slice(0, page.limit);
                const last = pageRows.at(-1);
                const next =
                  rows.length > page.limit && last
                    ? encodeCursor(
                        page.sort,
                        filter,
                        page.sort === "best-match"
                          ? [
                              ("score" in last ? last.score : null) ?? null,
                              last.dateKey,
                              last.jobId,
                            ]
                          : [last.dateKey, last.jobId],
                      )
                    : null;
                const jobIds = yield* Effect.forEach(pageRows, (row) => decodeJobId(row.jobId));
                const labelIds = yield* findLabelIds(tx, profileId, jobIds);
                const matches = Map.groupBy(
                  yield* findMatchSummaries(tx, page.readyVersionIds, jobIds),
                  (match) => match.jobId,
                );
                const items = yield* Effect.forEach(pageRows, (row) =>
                  Effect.gen(function* () {
                    const entry = yield* decodeEntry(row);
                    return {
                      ...entry,
                      ...(yield* decodeJobFacts(row)),
                      labelIds: labelIds.get(entry.jobId) ?? [],
                      matches: matches.get(entry.jobId) ?? [],
                    } satisfies StoredListedJob;
                  }),
                );
                const total =
                  page.cursor === undefined
                    ? yield* countOf(
                        tx
                          .select({ n: countInt })
                          .from(profileJobs)
                          .innerJoin(jobs, listedJobCopy)
                          .where(and(base, inFolder, matchesQuery)),
                      )
                    : null;
                if (!page.counts) return { items, next, total, counts: null };

                const labelRows = yield* tx
                  .select({ id: labels.id })
                  .from(labels)
                  .where(eq(labels.profileId, profileId))
                  .orderBy(asc(labels.createdAt), asc(labels.id));
                const countedFolders: ReadonlyArray<JobListFolder> = [
                  ...(["inbox", "starred", "archive", "all", "trash"] as const).map((kind) => ({
                    kind,
                  })),
                  ...stageSchema.literals.map((stage) => ({
                    kind: "stage" as const,
                    stage,
                  })),
                ];
                const profileLabelIds = yield* Effect.forEach(labelRows, (row) =>
                  decodeLabelId(row.id),
                );
                const [folderRow] = yield* tx
                  .select(
                    Object.fromEntries(
                      countedFolders.flatMap((folder, index) => {
                        const where = folderWhere(folder) ?? sql`true`;
                        return [
                          [`t${index}`, sql<number>`(count(*) filter (where ${where}))::int`],
                          [
                            `u${index}`,
                            sql<number>`(count(*) filter (where ${where} and ${profileJobs.seenAt} is null))::int`,
                          ],
                        ];
                      }),
                    ),
                  )
                  .from(profileJobs)
                  .innerJoin(jobs, listedJobCopy)
                  .where(base);
                // Grouped by label: one join, not a membership lookup per job and label.
                const labelCountRows = yield* tx
                  .select({
                    labelId: profileJobLabels.labelId,
                    total: countInt,
                    unseen: sql<number>`(count(*) filter (where ${profileJobs.seenAt} is null))::int`,
                  })
                  .from(profileJobs)
                  .innerJoin(jobs, listedJobCopy)
                  .innerJoin(
                    profileJobLabels,
                    and(
                      eq(profileJobLabels.profileId, profileJobs.profileId),
                      eq(profileJobLabels.jobId, profileJobs.jobId),
                    ),
                  )
                  .where(and(base, isNull(profileJobs.trashedAt)))
                  .groupBy(profileJobLabels.labelId);
                const labelCounts = new Map(labelCountRows.map((row) => [row.labelId, row]));
                const all = yield* countOf(
                  tx
                    .select({ n: countInt })
                    .from(profileJobs)
                    .innerJoin(jobs, listedJobCopy)
                    .where(listed),
                );
                const resumeRows = yield* tx
                  .select({
                    resumeVersionId: resumeVersionJobs.resumeVersionId,
                    total: countInt,
                  })
                  .from(profileJobs)
                  .innerJoin(jobs, listedJobCopy)
                  .innerJoin(resumeVersionJobs, eq(resumeVersionJobs.jobId, profileJobs.jobId))
                  .where(
                    and(
                      listed,
                      inArray(resumeVersionJobs.resumeVersionId, [...page.readyVersionIds]),
                    ),
                  )
                  .groupBy(resumeVersionJobs.resumeVersionId);
                const totals = new Map(resumeRows.map((row) => [row.resumeVersionId, row.total]));
                // Not joined with job copies: emptyTrash deletes entries without one too.
                const trashAll = yield* countOf(
                  tx
                    .select({ n: countInt })
                    .from(profileJobs)
                    .where(and(listed, isNotNull(profileJobs.trashedAt))),
                );
                const processing = yield* countOf(
                  tx
                    .select({ n: countInt })
                    .from(profileJobs)
                    .innerJoin(jobs, listedJobCopy)
                    .innerJoin(resumeVersionJobs, eq(resumeVersionJobs.jobId, profileJobs.jobId))
                    .where(
                      and(
                        listed,
                        inArray(resumeVersionJobs.resumeVersionId, [...versions]),
                        eq(resumeVersionJobs.assessmentStatus, "processing"),
                      ),
                    ),
                );
                const matched = versions.reduce((sum, id) => sum + (totals.get(id) ?? 0), 0);
                return {
                  items,
                  next,
                  total,
                  counts: {
                    folders: [
                      ...countedFolders.map((folder, index) => ({
                        folder,
                        total: folderRow?.[`t${index}`] ?? 0,
                        unseen: folderRow?.[`u${index}`] ?? 0,
                      })),
                      ...profileLabelIds.map((labelId) => ({
                        folder: { kind: "label" as const, labelId },
                        total: labelCounts.get(labelId)?.total ?? 0,
                        unseen: labelCounts.get(labelId)?.unseen ?? 0,
                      })),
                    ],
                    all,
                    resumes: page.readyVersionIds.map((resumeVersionId) => ({
                      resumeVersionId,
                      total: totals.get(resumeVersionId) ?? 0,
                    })),
                    trashAll,
                    processing,
                    pending: all * versions.length - matched,
                  },
                } satisfies StoredJobListPage;
              }),
            { isolationLevel: "repeatable read", accessMode: "read only" },
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }),
      findMatches: Effect.fn("findMatches")(
        (resumeVersionIds, jobIds) => findMatchSummaries(db, resumeVersionIds, jobIds),
        Effect.orDie,
      ),
      findListedMatch: Effect.fn("findListedMatch")(function* (profileId, resumeVersionId, jobId) {
        const [row] = yield* db
          .select(matchColumns)
          .from(resumeVersionJobs)
          .where(
            and(
              matchKey(resumeVersionId, jobId),
              exists(
                db
                  .select({ jobId: profileJobs.jobId })
                  .from(profileJobs)
                  .where(entriesOf(profileId, [jobId])),
              ),
            ),
          );
        return row && (yield* decodeMatch(row));
      }, Effect.orDie),
      saveJobLabel: Effect.fn("saveJobLabel")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, _entries, profileId) =>
          Effect.gen(function* () {
            const [label] = yield* tx
              .select({ id: labels.id })
              .from(labels)
              .where(and(eq(labels.id, input.labelId), eq(labels.profileId, profileId)))
              .for("share");
            if (!label) return yield* new LabelNotFound({ labelId: input.labelId });
            const jobIds = [...new Set(input.jobIds)];
            const memberships = and(
              eq(profileJobLabels.profileId, profileId),
              inArray(profileJobLabels.jobId, jobIds),
            );
            if (input.present) {
              yield* tx
                .insert(profileJobLabels)
                .values(
                  jobIds.map((jobId) => ({
                    profileId,
                    jobId,
                    labelId: label.id,
                  })),
                )
                .onConflictDoNothing();
            } else {
              yield* tx
                .delete(profileJobLabels)
                .where(and(memberships, eq(profileJobLabels.labelId, label.id)));
            }
            const rows = yield* tx
              .select({
                jobId: profileJobLabels.jobId,
                labelId: profileJobLabels.labelId,
              })
              .from(profileJobLabels)
              .innerJoin(labels, eq(labels.id, profileJobLabels.labelId))
              .where(and(memberships, eq(labels.profileId, profileId)))
              .orderBy(asc(profileJobLabels.addedAt), asc(profileJobLabels.labelId));
            const byJob = Map.groupBy(rows, (row) => row.jobId);
            return yield* Effect.forEach(jobIds, (jobId) =>
              Effect.map(
                Effect.forEach(byJob.get(jobId) ?? [], (row) => decodeLabelId(row.labelId)),
                (labelIds) => ({ jobId, labelIds }),
              ),
            );
          }),
        );
      }),
      saveJobSeen: Effect.fn("saveJobSeen")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, entries) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(profileJobs)
              .set({
                seenAt: input.seen ? sql`coalesce(${profileJobs.seenAt}, now())` : null,
              })
              .where(entries)
              .returning({
                jobId: profileJobs.jobId,
                seenAt: profileJobs.seenAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.map(decodeJobId(row.jobId), (jobId) => ({
                jobId,
                seenAt: nullableDateTime(row.seenAt),
              })),
            );
          }),
        );
      }),
      saveJobStage: Effect.fn("saveJobStage")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, entries) =>
          Effect.gen(function* () {
            const changed = sql`${profileJobs.stage} is distinct from ${input.stage}`;
            const rows = yield* tx
              .update(profileJobs)
              .set({
                stage: input.stage,
                stageChangedAt: sql`case when ${changed} then now() else ${profileJobs.stageChangedAt} end`,
                // Setting any stage, including the Inbox (null), takes a job out of the archive.
                archivedAt: null,
                appliedAt:
                  input.stage === "applied"
                    ? sql`case when ${changed} then now() else ${profileJobs.appliedAt} end`
                    : profileJobs.appliedAt,
                seenAt: sql`case when ${changed} then coalesce(${profileJobs.seenAt}, now()) else ${profileJobs.seenAt} end`,
              })
              .where(entries)
              .returning({
                jobId: profileJobs.jobId,
                stage: profileJobs.stage,
                stageChangedAt: profileJobs.stageChangedAt,
                archivedAt: profileJobs.archivedAt,
                appliedAt: profileJobs.appliedAt,
                seenAt: profileJobs.seenAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.map(decodeJobId(row.jobId), (jobId) => ({
                ...row,
                jobId,
                stageChangedAt: nullableDateTime(row.stageChangedAt),
                archivedAt: nullableDateTime(row.archivedAt),
                appliedAt: nullableDateTime(row.appliedAt),
                seenAt: nullableDateTime(row.seenAt),
              })),
            );
          }),
        );
      }),
      saveJobStarred: Effect.fn("saveJobStarred")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, entries) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(profileJobs)
              .set({
                starredAt: input.starred ? sql`coalesce(${profileJobs.starredAt}, now())` : null,
              })
              .where(entries)
              .returning({
                jobId: profileJobs.jobId,
                starredAt: profileJobs.starredAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.map(decodeJobId(row.jobId), (jobId) => ({
                jobId,
                starredAt: nullableDateTime(row.starredAt),
              })),
            );
          }),
        );
      }),
      saveJobArchived: Effect.fn("saveJobArchived")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, entries) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(profileJobs)
              .set({
                archivedAt: input.archived ? sql`coalesce(${profileJobs.archivedAt}, now())` : null,
                seenAt: sql`coalesce(${profileJobs.seenAt}, now())`,
              })
              .where(entries)
              .returning({
                jobId: profileJobs.jobId,
                archivedAt: profileJobs.archivedAt,
                seenAt: profileJobs.seenAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.map(decodeJobId(row.jobId), (jobId) => ({
                jobId,
                archivedAt: nullableDateTime(row.archivedAt),
                seenAt: nullableDateTime(row.seenAt),
              })),
            );
          }),
        );
      }),
      saveJobTrashed: Effect.fn("saveJobTrashed")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, entries) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(profileJobs)
              .set({
                trashedAt: input.trashed ? sql`coalesce(${profileJobs.trashedAt}, now())` : null,
                seenAt: sql`coalesce(${profileJobs.seenAt}, now())`,
              })
              .where(entries)
              .returning({
                jobId: profileJobs.jobId,
                trashedAt: profileJobs.trashedAt,
                seenAt: profileJobs.seenAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.map(decodeJobId(row.jobId), (jobId) => ({
                jobId,
                trashedAt: nullableDateTime(row.trashedAt),
                seenAt: nullableDateTime(row.seenAt),
              })),
            );
          }),
        );
      }),
      deleteTrashedJobs: Effect.fn("deleteTrashedJobs")(function* (profileId, input) {
        const rows = yield* db
          .update(profileJobs)
          .set({ deletedAt: sql`coalesce(${profileJobs.deletedAt}, now())` })
          .where(
            and(
              eq(profileJobs.profileId, profileId),
              "jobIds" in input
                ? inArray(profileJobs.jobId, [...new Set(input.jobIds)])
                : undefined,
              isNotNull(profileJobs.trashedAt),
              isNull(profileJobs.deletedAt),
            ),
          )
          .returning({ jobId: profileJobs.jobId })
          .pipe(Effect.orDie);
        return yield* Effect.forEach(rows, (row) => decodeJobId(row.jobId));
      }),
      saveJobNote: Effect.fn("saveJobNote")(function* (profileId, input) {
        return yield* withJobEntries(profileId, { jobIds: [input.jobId] }, (tx, entries) =>
          Effect.gen(function* () {
            const [row] = yield* tx
              .update(profileJobs)
              .set({ note: input.note.trim() ? input.note : null })
              .where(entries)
              .returning({
                jobId: profileJobs.jobId,
                note: profileJobs.note,
              });
            if (!row) return yield* Effect.die(new Error("Job note update returned no row"));
            return { ...row, jobId: yield* decodeJobId(row.jobId) };
          }),
        );
      }),
      findStoredMatch: Effect.fn("findStoredMatch")(function* (resumeVersionId, jobId) {
        const [row] = yield* db
          .select({
            asOf: resumeVersionJobs.assessedAsOf,
            criterionAssessments: resumeVersionJobs.criterionAssessments,
            classifierResults: resumeVersionJobs.classifierResults,
          })
          .from(resumeVersionJobs)
          .where(matchKey(resumeVersionId, jobId));
        if (!row) return undefined;
        const { asOf, criterionAssessments, classifierResults } = row;
        if (criterionAssessments !== null && asOf === null) {
          return yield* Effect.die(new Error("Stored match has assessments but no as-of month"));
        }
        return {
          ...(criterionAssessments !== null &&
            asOf !== null && {
              assessments: {
                asOf,
                criterionAssessments: yield* decodeCriterionAssessments(criterionAssessments),
              },
            }),
          classifierResults: classifierResults ?? {},
        };
      }, Effect.orDie),
      startMatching: Effect.fn("startMatching")(function* (resumeVersionId, jobId, { recompute }) {
        return yield* db
          .insert(resumeVersionJobs)
          .values({ resumeVersionId, jobId, assessmentStatus: "processing" })
          .onConflictDoUpdate({
            target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
            set: recompute
              ? {
                  assessmentStatus: "processing",
                  assessedAsOf: null,
                  criterionAssessments: null,
                  ...summaryColumns(null),
                }
              : { assessmentStatus: "processing" },
            ...(!recompute && { setWhere: assessmentsAbsent }),
          });
      }, Effect.orDie),
      storeCriterionAssessments: Effect.fn("storeCriterionAssessments")(function* (
        resumeVersionId,
        jobId,
        assessments,
      ) {
        const stored = {
          assessmentStatus: "ready" as const,
          assessedAsOf: assessments.asOf,
          criterionAssessments: assessments.criterionAssessments,
          ...summaryColumns(assessments.summary),
        };
        return yield* db
          .insert(resumeVersionJobs)
          .values({ resumeVersionId, jobId, ...stored })
          .onConflictDoUpdate({
            target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
            set: stored,
            setWhere: assessmentsAbsent,
          });
      }, Effect.orDie),
      markMatchingFailed: Effect.fn("markMatchingFailed")(function* (resumeVersionId, jobId) {
        return yield* db
          .insert(resumeVersionJobs)
          .values({ resumeVersionId, jobId, assessmentStatus: "failed" })
          .onConflictDoUpdate({
            target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
            set: { assessmentStatus: "failed" },
            setWhere: assessmentsAbsent,
          });
      }, Effect.orDie),
      storeClassifierResult: Effect.fn("storeClassifierResult")(function* <
        K extends MatchClassifierId,
      >(
        resumeVersionId: ResumeVersionId,
        jobId: JobId,
        classifier: K,
        result: NonNullable<MatchClassifierResults[K]>,
        { replace }: { replace: boolean },
      ) {
        const stored = sql`coalesce(${resumeVersionJobs.classifierResults}, '{}'::jsonb)`;
        const computed = sql`excluded.classifier_results`;
        return yield* db
          .insert(resumeVersionJobs)
          .values({
            resumeVersionId,
            jobId,
            // Processing until the paired matching settles it: for a ready resume, assessCriterions
            // always ends ready or failed.
            assessmentStatus: "processing",
            classifierResults: { [classifier]: result },
          })
          .onConflictDoUpdate({
            target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
            // jsonb `||` keeps the right operand's keys.
            set: {
              classifierResults: replace
                ? sql`${stored} || ${computed}`
                : sql`${computed} || ${stored}`,
            },
          });
      }, Effect.orDie),
    });
  }),
);

/** A nullable `timestamptz` column as the contracts' nullable `DateTime.Utc`. */
function nullableDateTime(date: Date | null): DateTime.Utc | null {
  return date === null ? null : DateTime.fromDateUnsafe(date);
}

// Stored data is decoded with its owners' schemas; bad stored data is a defect. JSON columns
// holding IDs are decoded whole (#16).
const decodeJobId = (id: string) => Schema.decodeUnknownEffect(jobIdSchema)(id).pipe(Effect.orDie);
const decodeResumeVersionId = (id: string) =>
  Schema.decodeUnknownEffect(resumeVersionIdSchema)(id).pipe(Effect.orDie);
const decodeLabelId = (id: string) =>
  Schema.decodeUnknownEffect(labelSchema.fields.id)(id).pipe(Effect.orDie);
const decodeProfileId = (id: string) =>
  Schema.decodeUnknownEffect(profileIdSchema)(id).pipe(Effect.orDie);
const decodeStructuredJob = (value: unknown) =>
  Schema.decodeUnknownEffect(structuredJobSchema)(value).pipe(Effect.orDie);
const decodeCriterionAssessments = (value: unknown) =>
  Schema.decodeUnknownEffect(Schema.Array(criterionAssessmentSchema))(value).pipe(Effect.orDie);

/** Every summary column is set exactly when criterion assessments are stored. */
const summaryOf = (row: {
  requiredMet: number | null;
  requiredNotMet: number | null;
  requiredUnknown: number | null;
  preferredMet: number | null;
  preferredNotMet: number | null;
  preferredUnknown: number | null;
}): Effect.Effect<MatchSummary | null> => {
  const counts = [
    row.requiredMet,
    row.requiredNotMet,
    row.requiredUnknown,
    row.preferredMet,
    row.preferredNotMet,
    row.preferredUnknown,
  ];
  if (counts.every((count) => count === null)) return Effect.succeed(null);
  const [rm, rn, ru, pm, pn, pu] = counts;
  if (rm == null || rn == null || ru == null || pm == null || pn == null || pu == null) {
    return Effect.die(new Error("Stored match has a partial summary"));
  }
  return Effect.succeed({
    required: { met: rm, not_met: rn, unknown: ru },
    preferred: { met: pm, not_met: pn, unknown: pu },
  });
};

/** Joins a job list entry to its job copy, once the copy has posting facts. */
const listedJobCopy = and(eq(jobs.jobId, profileJobs.jobId), isNotNull(jobs.postingRevision));

/** A second reference to the matches table, for subqueries correlated with a listed job. */
const scopeMatches = alias(resumeVersionJobs, "scope_matches");

const countInt = sql<number>`count(*)::int`;

/** The single count row's value. */
const countOf = <E, R>(query: Effect.Effect<ReadonlyArray<{ n: number }>, E, R>) =>
  Effect.map(query, ([row]) => row?.n ?? 0);

/** The folder's condition on a listed job; undefined for "any". */
function folderWhere(folder: JobListFolder): SQL | undefined {
  if (folder.kind === "any") return undefined;
  if (folder.kind === "trash") return isNotNull(profileJobs.trashedAt);
  const untrashed = isNull(profileJobs.trashedAt);
  switch (folder.kind) {
    case "inbox":
      return and(untrashed, isNull(profileJobs.stage), isNull(profileJobs.archivedAt));
    case "archive":
      return and(untrashed, isNotNull(profileJobs.archivedAt));
    case "starred":
      return and(untrashed, isNotNull(profileJobs.starredAt));
    case "all":
      return untrashed;
    case "stage":
      return and(untrashed, eq(profileJobs.stage, folder.stage));
    case "label":
      return and(
        untrashed,
        sql`exists (select 1 from ${profileJobLabels} where ${profileJobLabels.profileId} = ${profileJobs.profileId} and ${profileJobLabels.jobId} = ${profileJobs.jobId} and ${profileJobLabels.labelId} = ${folder.labelId})`,
      );
  }
}

/** A LIKE pattern containing `text` literally; backslash is Postgres's default LIKE escape. */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

/** The job facts a list row reads from job-search's copy. */
const jobFactColumns = {
  title: jobs.title,
  company: jobs.company,
  url: jobs.url,
  datePosted: jobs.datePosted,
  lastFetchedAt: jobs.lastFetchedAt,
  offline: jobs.offline,
  salary: jobs.salary,
  employmentType: jobs.employmentType,
  locationTypes: jobs.locationTypes,
  candidateCountries: jobs.candidateCountries,
  jobClassifiers: jobs.jobClassifiers,
};

const decodeJobListJob = Schema.decodeUnknownEffect(jobListJobSchema);
const decodeJobClassifiers = Schema.decodeUnknownEffect(jobClassifierResultsSchema);

/** A stored copy's facts as the job list contract shows them; bad stored facts are defects. */
const decodeJobFacts = (
  row: {
    jobId: string;
    datePosted: Date | null;
    lastFetchedAt: Date | null;
    jobClassifiers: unknown;
  } & Record<string, unknown>,
) =>
  Effect.all({
    job: decodeJobListJob({
      id: row.jobId,
      title: row.title,
      company: row.company,
      url: row.url,
      datePosted: row.datePosted?.toISOString(),
      lastFetchedAt: row.lastFetchedAt?.toISOString(),
      offline: row.offline,
      salary: row.salary,
      employmentType: row.employmentType,
      locationTypes: row.locationTypes,
      candidateCountries: row.candidateCountries,
    }),
    jobClassifiers: decodeJobClassifiers(row.jobClassifiers),
  }).pipe(Effect.orDie);

/** The sort keys after which a cursor continues: date and job ID, best match with the score first. */
type CursorKey = readonly [string, string] | readonly [string | null, string, string];

/** Ties a cursor to the folder, scope and query it was read with. */
const filterHash = ({
  folder,
  resumeId,
  query,
}: Pick<JobListPageQuery, "folder" | "resumeId" | "query">) =>
  createHash("sha256")
    .update(JSON.stringify([folder, resumeId ?? null, query?.trim() ?? ""]))
    .digest("base64url")
    .slice(0, 16);

const encodeCursor = (sort: JobListSort, filter: string, key: CursorKey): JobListCursor =>
  Schema.decodeSync(jobListCursorSchema)(
    Buffer.from(JSON.stringify({ v: 1, s: sort, h: filter, k: key })).toString("base64url"),
  );

/** Postgres `timestamptz::text`, e.g. "2026-10-24 17:00:11.275+00". */
const timestampText =
  /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?[+-](\d{2})(:(\d{2}))?$/;

/** Whether `value` is a possible `timestamptz::text`: a real calendar date and time, a real offset. */
const isTimestampText = (value: unknown): value is string => {
  const parts = typeof value === "string" ? timestampText.exec(value) : null;
  if (!parts) return false;
  const [year, month, day, hour, minute, second, , offsetHour, , offsetMinute] = parts
    .slice(1)
    .map((part) => (part === undefined ? 0 : Number(part.replace(/^[.:]/, ""))));
  const date = new Date(Date.UTC(year!, month! - 1, day!, hour!, minute!, second!));
  return (
    year! >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month! - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second &&
    offsetHour! <= 15 &&
    offsetMinute! < 60
  );
};

/** A Postgres `double precision::text` of a finite number. */
const isScoreText = (value: unknown): value is string => {
  const parts = typeof value === "string" ? /^-?(\d+(?:\.\d+)?)(e[+-]?\d+)?$/i.exec(value) : null;
  if (!parts) return false;
  const number = Number(value);
  // Postgres rejects values outside double range, including nonzero ones that underflow to 0.
  return Number.isFinite(number) && (number !== 0 || /^[0.]+$/.test(parts[1]!));
};

const decodeCursor = (cursor: JobListCursor, sort: JobListSort, filter: string) => {
  const invalid = Effect.fail(new InvalidCursor({ cursor }));
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString());
  } catch {
    return invalid;
  }
  if (typeof parsed !== "object" || parsed === null) return invalid;
  const { v, s, h, k } = parsed as Record<string, unknown>;
  if (v !== 1 || s !== sort || h !== filter || !Array.isArray(k)) return invalid;
  const isDate = isTimestampText;
  const isId = (value: unknown): value is string => typeof value === "string" && value !== "";
  if (sort === "newest") {
    const [date, id] = k;
    return k.length === 2 && isDate(date) && isId(id)
      ? Effect.succeed<CursorKey>([date, id])
      : invalid;
  }
  const [score, date, id] = k;
  const validScore = score === null || isScoreText(score);
  return k.length === 3 && validScore && isDate(date) && isId(id)
    ? Effect.succeed<CursorKey>([score as string | null, date, id])
    : invalid;
};
