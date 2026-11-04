/**
 * Persistence of job-search's tables: jobs (catalog job facts), profile_jobs, resume_version_jobs,
 * labels and profile_job_labels.
 */
export * as JobSearchStore from "./store";

import { and, asc, eq, exists, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import type { MatchClassifierId, MatchClassifierResults } from "#packages/classify/schema";
import { Database, isDatabaseError } from "#packages/db/service";
import type { JobChanged } from "#packages/job-catalog/schema";
import {
  type CriterionAssessment,
  criterionAssessmentSchema,
} from "#packages/matching-core/schema";
import {
  type ProfileId,
  type ResumeVersionId,
  resumeVersionIdSchema,
} from "#packages/profile/schema";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";

import {
  type DeleteJobsInput,
  type DeleteJobsOutput,
  type EmptyTrashInput,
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

/** A stored match as the job list and match reads show it. */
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
   * Stores the event's job facts, unless the stored copy has the same or a higher revision, so
   * repeated and out-of-order events never regress it.
   */
  readonly saveJobFacts: (event: JobChanged) => Effect.Effect<void>;
  /** Lists only this profile's labels, oldest first; legacy colorless labels display as zinc. */
  readonly listLabels: (profileId: ProfileId) => Effect.Effect<ReadonlyArray<Label>>;
  /**
   * Saves the job to the profile's job list unless an entry exists; never changes an existing
   * entry, so triage, trash and deletion are kept. Whether the entry is active: not deleted
   * (trashed counts as active).
   */
  readonly saveJob: (profileId: ProfileId, jobId: JobId) => Effect.Effect<boolean>;
  /** The profile's saved jobs that are not deleted, trashed ones included. */
  readonly listSavedJobIds: (profileId: ProfileId) => Effect.Effect<ReadonlyArray<JobId>>;
  /** Creates a label under the profile. */
  readonly createLabel: (
    profileId: ProfileId,
    label: Pick<Label, "name" | "color">,
  ) => Effect.Effect<Label>;
  /** The profile's non-deleted job list entry for the job; undefined when absent. */
  readonly findJobEntry: (
    profileId: ProfileId,
    jobId: JobId,
  ) => Effect.Effect<StoredJobEntry | undefined>;
  /**
   * From one repeatable-read snapshot: the profile's non-deleted job list entries and each entry's
   * label IDs, oldest added first.
   */
  readonly findJobList: (profileId: ProfileId) => Effect.Effect<{
    entries: ReadonlyArray<StoredJobEntry>;
    labelIds: ReadonlyMap<JobId, ReadonlyArray<Label["id"]>>;
  }>;
  /** The stored matches of `resumeVersionIds` against `jobIds`; empty when either is empty. */
  readonly findMatches: (
    resumeVersionIds: ReadonlyArray<ResumeVersionId>,
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<StoredMatchStatus>>;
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

    const labelColumns = { id: labels.id, name: labels.name, color: labels.color };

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

    return Service.of({
      saveJobFacts: Effect.fn("saveJobFacts")(function* ({ jobId, revision, job }) {
        const facts = {
          revision,
          title: job.title,
          company: job.company,
          url: job.url.href,
          datePosted: DateTime.toDateUtc(job.datePosted),
          offline: job.offline,
          salary: job.salary,
          employmentType: job.employmentType,
          locationTypes: [...job.locationTypes],
          candidateCountries: [...job.candidateCountries],
          prepared: job.prepared,
          classifierResults: job.classifierResults,
        };
        yield* db
          .insert(jobs)
          .values({ jobId, ...facts })
          .onConflictDoUpdate({
            target: jobs.jobId,
            set: facts,
            setWhere: sql`excluded.revision > ${jobs.revision}`,
          });
      }, Effect.orDie),
      saveJob: Effect.fn("saveJob")(function* (profileId, jobId) {
        yield* db.insert(profileJobs).values({ profileId, jobId }).onConflictDoNothing();
        const active = yield* db
          .select({ jobId: profileJobs.jobId })
          .from(profileJobs)
          .where(entriesOf(profileId, [jobId]));
        return active.length > 0;
      }, Effect.orDie),
      listSavedJobIds: Effect.fn("listSavedJobIds")(function* (profileId) {
        const rows = yield* db
          .select({ jobId: profileJobs.jobId })
          .from(profileJobs)
          .where(and(eq(profileJobs.profileId, profileId), isNull(profileJobs.deletedAt)));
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
        return { id: yield* decodeLabelId(row.id), name: row.name, color } satisfies Label;
      }, Effect.orDie),
      findJobEntry: Effect.fn("findJobEntry")(function* (profileId, jobId) {
        const [row] = yield* db
          .select(entryColumns)
          .from(profileJobs)
          .where(entriesOf(profileId, [jobId]));
        return row && (yield* decodeEntry(row));
      }, Effect.orDie),
      findJobList: Effect.fn("findJobList")(function* (profileId) {
        // Repeatable read: entries and labels come from one snapshot.
        const { entryRows, labelRows } = yield* db
          .transaction(
            (tx) =>
              Effect.gen(function* () {
                const entryRows = yield* tx
                  .select(entryColumns)
                  .from(profileJobs)
                  .where(and(eq(profileJobs.profileId, profileId), isNull(profileJobs.deletedAt)));
                const labelRows = yield* tx
                  .select({ jobId: profileJobLabels.jobId, labelId: profileJobLabels.labelId })
                  .from(profileJobLabels)
                  .innerJoin(labels, eq(labels.id, profileJobLabels.labelId))
                  .where(
                    and(eq(profileJobLabels.profileId, profileId), eq(labels.profileId, profileId)),
                  )
                  .orderBy(asc(profileJobLabels.addedAt), asc(profileJobLabels.labelId));
                return { entryRows, labelRows };
              }),
            { isolationLevel: "repeatable read", accessMode: "read only" },
          )
          .pipe(Effect.orDie);
        const labelIds = new Map<JobId, Label["id"][]>();
        for (const row of labelRows) {
          const jobId = yield* decodeJobId(row.jobId);
          labelIds.set(jobId, [...(labelIds.get(jobId) ?? []), yield* decodeLabelId(row.labelId)]);
        }
        return {
          entries: yield* Effect.forEach(entryRows, decodeEntry),
          labelIds,
        };
      }),
      findMatches: Effect.fn("findMatches")(function* (resumeVersionIds, jobIds) {
        if (resumeVersionIds.length === 0 || jobIds.length === 0) return [];
        const rows = yield* db
          .select(matchColumns)
          .from(resumeVersionJobs)
          .where(
            and(
              inArray(resumeVersionJobs.resumeVersionId, [...resumeVersionIds]),
              inArray(resumeVersionJobs.jobId, [...jobIds]),
            ),
          );
        return yield* Effect.forEach(rows, decodeMatch);
      }, Effect.orDie),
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
                .values(jobIds.map((jobId) => ({ profileId, jobId, labelId: label.id })))
                .onConflictDoNothing();
            } else {
              yield* tx
                .delete(profileJobLabels)
                .where(and(memberships, eq(profileJobLabels.labelId, label.id)));
            }
            const rows = yield* tx
              .select({ jobId: profileJobLabels.jobId, labelId: profileJobLabels.labelId })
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
              .set({ seenAt: input.seen ? sql`coalesce(${profileJobs.seenAt}, now())` : null })
              .where(entries)
              .returning({ jobId: profileJobs.jobId, seenAt: profileJobs.seenAt });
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
              .returning({ jobId: profileJobs.jobId, starredAt: profileJobs.starredAt });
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
              .returning({ jobId: profileJobs.jobId, note: profileJobs.note });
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
const decodeCriterionAssessments = (value: unknown) =>
  Schema.decodeUnknownEffect(Schema.Array(criterionAssessmentSchema))(value).pipe(Effect.orDie);
