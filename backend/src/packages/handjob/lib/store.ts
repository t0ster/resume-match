export * as HandjobStore from "./store";

import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import type { UserId } from "#lib/auth";
import {
  jobs,
  labels,
  profileJobLabels,
  profileJobs,
  profiles,
  resumeVersionJobs,
  resumeVersions,
  resumes,
} from "#packages/db/schema";
import { Database, isDatabaseError } from "#packages/db/service";
import { type Assessment, criterionAssessmentSchema } from "#packages/matching-core/schema";
import {
  type ProfileId,
  profileIdSchema,
  type ResumeId,
  resumeIdSchema,
} from "#packages/profile/schema";
import {
  type JobCriterion,
  type JobId,
  jobIdSchema,
  structuredJobSchema,
} from "#packages/structured-job/schema";
import { structuredResumeSchema } from "#packages/structured-resume/schema";

import {
  type Label,
  type CreateLabelInput,
  type ListLabelsInput,
  type SetJobLabelInput,
  type SetJobLabelOutput,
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
  type DeleteJobsInput,
  type DeleteJobsOutput,
  type EmptyTrashInput,
  type SetJobNoteInput,
  type SetJobNoteOutput,
  type GetJobOutput,
  type JobListEntry,
  type JobListMatch,
  JobNotInJobList,
  LabelNotFound,
  labelSchema,
  type Match,
  MatchNotFound,
} from "../schema";

/**
 * Shared job triage persistence. Database failures are defects; methods fail only with the domain
 * errors in `../schema`.
 */
export interface Interface {
  /** Lists only this user's labels, oldest first; legacy colorless labels display as zinc. */
  readonly listLabels: (input: ListLabelsInput) => Effect.Effect<ReadonlyArray<Label>>;
  /** Creates a label under the caller's profile, creating that profile on first use atomically. */
  readonly createLabel: (input: CreateLabelInput) => Effect.Effect<Label>;
  /** Full job and the user's note; jobs outside the user's job list are indistinguishable from missing ones. */
  readonly findJob: (userId: UserId, jobId: JobId) => Effect.Effect<GetJobOutput, JobNotInJobList>;
  /**
   * The user's job list, newest posting first, then by job ID; empty for unknown users. Each entry
   * holds the matches of the user's resumes that are not deleted, oldest resume first. Labels are
   * limited to the profile's labels, oldest added first.
   */
  readonly findJobEntries: (userId: UserId) => Effect.Effect<ReadonlyArray<JobListEntry>>;
  /** A match of one of the user's resumes that is not deleted. */
  readonly findMatch: (
    userId: UserId,
    resumeId: ResumeId,
    jobId: JobId,
  ) => Effect.Effect<Match, MatchNotFound>;
  /** Atomically edits one owned label on locked profile jobs; repeats retain membership timestamps. */
  readonly saveJobLabel: (
    input: SetJobLabelInput,
  ) => Effect.Effect<SetJobLabelOutput, JobNotInJobList | LabelNotFound>;
  /** Sets only seen state on locked entries, preserving an existing seen time. */
  readonly saveJobSeen: (
    input: SetJobSeenInput,
  ) => Effect.Effect<SetJobSeenOutput, JobNotInJobList>;
  /** Every call unarchives; a stage transition also changes its time and seen state. */
  readonly saveJobStage: (
    input: SetJobStageInput,
  ) => Effect.Effect<SetJobStageOutput, JobNotInJobList>;
  /** Sets only star state, retaining the first time while the star remains set. */
  readonly saveJobStarred: (
    input: SetJobStarredInput,
  ) => Effect.Effect<SetJobStarredOutput, JobNotInJobList>;
  /** Archiving and unarchiving also mark seen, without replacing timestamps already present. */
  readonly saveJobArchived: (
    input: SetJobArchivedInput,
  ) => Effect.Effect<SetJobArchivedOutput, JobNotInJobList>;
  /** Moving to trash and restoring also mark seen, without replacing timestamps already present. */
  readonly saveJobTrashed: (
    input: SetJobTrashedInput,
  ) => Effect.Effect<SetJobTrashedOutput, JobNotInJobList>;
  /**
   * Marks the user's trashed entries deleted, all of them or only `jobIds`; entries outside the
   * trash or already deleted are ignored. Returns the newly deleted jobs.
   */
  readonly deleteTrashedJobs: (
    input: DeleteJobsInput | EmptyTrashInput,
  ) => Effect.Effect<DeleteJobsOutput>;
  /** Stores one private note without modifying any timestamps or other fields. */
  readonly saveJobNote: (
    input: SetJobNoteInput,
  ) => Effect.Effect<SetJobNoteOutput, JobNotInJobList>;
}

/** Transactions and SQL representations stay private. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/handjob/HandjobStore",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;

    const labelColumns = { id: labels.id, name: labels.name, color: labels.color };

    /** Joins a resume version to its resume when it is the resume's original, its only version. */
    const originalVersionOfResume = and(
      eq(resumes.id, resumeVersions.resumeId),
      isNull(resumeVersions.parentId),
    );

    /**
     * Inconsistent stored matches are defects: never present partial or ambiguously attributed counts.
     * Untraced: runs once per match row, so a span each would flood traces.
     */
    const summarizeJobMatch = Effect.fnUntraced(function* (
      assessments: readonly { criterionId: string; assessment: Assessment }[] | null,
      structuredJob: {
        criterions: readonly { id: string; importance: JobCriterion["importance"] }[];
      } | null,
    ): Effect.fn.Return<JobListMatch["summary"]> {
      if (assessments === null) return null;
      if (structuredJob === null) {
        return yield* Effect.die(
          new Error("Job match summary has assessments but no structured job"),
        );
      }
      const criterions = new Map(
        structuredJob.criterions.map((criterion) => [criterion.id, criterion]),
      );
      if (criterions.size !== structuredJob.criterions.length) {
        return yield* Effect.die(
          new Error("Job match summary has duplicate structured job criterion IDs"),
        );
      }
      const summary = {
        required: { met: 0, not_met: 0, unknown: 0 },
        preferred: { met: 0, not_met: 0, unknown: 0 },
      };
      const assessedIds = new Set<string>();
      for (const { criterionId, assessment } of assessments) {
        const criterion = criterions.get(criterionId);
        if (!criterion) {
          return yield* Effect.die(
            new Error("Job match summary references an unknown criterion ID"),
          );
        }
        if (assessedIds.has(criterionId)) {
          return yield* Effect.die(
            new Error("Job match summary has duplicate criterion assessments"),
          );
        }
        assessedIds.add(criterionId);
        summary[criterion.importance][assessment]++;
      }
      if (assessedIds.size !== criterions.size) {
        return yield* Effect.die(new Error("Job match summary is missing criterion assessments"));
      }
      return summary;
    });

    type JobActionTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

    /**
     * Lock the user's job list entries before writing. Stable lock order prevents overlapping bulk
     * requests from deadlocking.
     */
    function withJobEntries<T, E>(
      input: Pick<SetJobSeenInput, "userId" | "jobIds">,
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
            const [profile] = yield* tx
              .select({ id: profiles.id })
              .from(profiles)
              .where(eq(profiles.userId, input.userId));
            if (!profile) return yield* new JobNotInJobList();
            const profileId = yield* decodeProfileId(profile.id);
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

    return Service.of({
      listLabels: Effect.fn("listLabels")(function* ({ userId }) {
        const rows = yield* db
          .select(labelColumns)
          .from(labels)
          .innerJoin(profiles, eq(profiles.id, labels.profileId))
          .where(eq(profiles.userId, userId))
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
      createLabel: Effect.fn("createLabel")(function* ({ userId, name, color }) {
        const row = yield* db.transaction((tx) =>
          Effect.gen(function* () {
            const [profile] = yield* tx
              .insert(profiles)
              .values({ userId })
              .onConflictDoUpdate({ target: profiles.userId, set: { userId } })
              .returning({ id: profiles.id });
            if (!profile)
              return yield* Effect.die(new Error("Label profile insert returned no row"));
            const [label] = yield* tx
              .insert(labels)
              .values({ profileId: profile.id, name, color })
              .returning(labelColumns);
            return label;
          }),
        );
        if (!row) return yield* Effect.die(new Error("Label insert returned no row"));
        return { id: yield* decodeLabelId(row.id), name: row.name, color } satisfies Label;
      }, Effect.orDie),
      findJob: Effect.fn("findJob")(function* (userId, jobId) {
        const [row] = yield* db
          .select({
            job: {
              id: jobs.id,
              title: jobs.title,
              company: jobs.company,
              url: jobs.url,
              datePosted: jobs.datePosted,
              lastFetchedAt: jobs.lastFetchedAt,
              offline: jobs.offline,
              markdown: jobs.markdown,
              salary: jobs.salary,
              employmentType: jobs.employmentType,
              locationTypes: jobs.locationTypes,
              candidateCountries: jobs.candidateCountries,
              structured: jobs.structured,
              classifierResults: jobs.classifierResults,
            },
            note: profileJobs.note,
          })
          .from(profileJobs)
          .innerJoin(profiles, eq(profiles.id, profileJobs.profileId))
          .innerJoin(jobs, eq(jobs.id, profileJobs.jobId))
          .where(
            and(
              eq(profileJobs.jobId, jobId),
              eq(profiles.userId, userId),
              isNull(profileJobs.deletedAt),
            ),
          )
          .pipe(Effect.orDie);
        if (!row) return yield* new JobNotInJobList();
        const { classifierResults, ...job } = row.job;
        return {
          ...job,
          id: yield* decodeJobId(job.id),
          structured: job.structured && (yield* decodeStructuredJob(job.structured)),
          url: new URL(job.url),
          datePosted: DateTime.fromDateUnsafe(job.datePosted),
          lastFetchedAt: DateTime.fromDateUnsafe(job.lastFetchedAt),
          note: row.note,
          jobClassifiers: classifierResults ?? {},
        };
      }),
      findJobEntries: Effect.fn("findJobEntries")(function* (userId) {
        // Repeatable read: entries, matches and labels come from one snapshot.
        const snapshot = yield* db
          .transaction(
            (tx) =>
              Effect.gen(function* () {
                const [profile] = yield* tx
                  .select({ id: profiles.id })
                  .from(profiles)
                  .where(eq(profiles.userId, userId));
                if (!profile) return undefined;

                const rows = yield* tx
                  .select({
                    job: {
                      id: jobs.id,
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
                      classifierResults: jobs.classifierResults,
                    },
                    triage: {
                      seenAt: profileJobs.seenAt,
                      stage: profileJobs.stage,
                      stageChangedAt: profileJobs.stageChangedAt,
                      archivedAt: profileJobs.archivedAt,
                      trashedAt: profileJobs.trashedAt,
                      starredAt: profileJobs.starredAt,
                      appliedAt: profileJobs.appliedAt,
                      note: profileJobs.note,
                    },
                  })
                  .from(profileJobs)
                  .innerJoin(jobs, eq(jobs.id, profileJobs.jobId))
                  .where(and(eq(profileJobs.profileId, profile.id), isNull(profileJobs.deletedAt)))
                  .orderBy(desc(jobs.datePosted), asc(jobs.id));

                const matchRows = yield* tx
                  .select({
                    jobId: resumeVersionJobs.jobId,
                    resumeId: resumes.id,
                    status: resumeVersionJobs.assessmentStatus,
                    asOf: resumeVersionJobs.assessedAsOf,
                    criterionAssessments: resumeVersionJobs.criterionAssessments,
                    classifiers: resumeVersionJobs.classifierResults,
                    structuredJob: jobs.structured,
                  })
                  .from(resumeVersionJobs)
                  .innerJoin(
                    resumeVersions,
                    eq(resumeVersions.id, resumeVersionJobs.resumeVersionId),
                  )
                  .innerJoin(resumes, originalVersionOfResume)
                  .innerJoin(jobs, eq(jobs.id, resumeVersionJobs.jobId))
                  .where(and(eq(resumes.profileId, profile.id), isNull(resumes.deletedAt)))
                  .orderBy(asc(resumes.createdAt), asc(resumes.id));

                const labelRows = yield* tx
                  .select({ jobId: profileJobLabels.jobId, labelId: profileJobLabels.labelId })
                  .from(profileJobLabels)
                  .innerJoin(labels, eq(labels.id, profileJobLabels.labelId))
                  .where(
                    and(
                      eq(profileJobLabels.profileId, profile.id),
                      eq(labels.profileId, profile.id),
                    ),
                  )
                  .orderBy(asc(profileJobLabels.addedAt), asc(profileJobLabels.labelId));
                return { rows, matchRows, labelRows };
              }),
            { isolationLevel: "repeatable read", accessMode: "read only" },
          )
          .pipe(Effect.orDie);
        if (!snapshot) return [];
        const { rows, matchRows, labelRows } = snapshot;
        const labelIdsByJob = Map.groupBy(labelRows, (row) => row.jobId);
        const matchesByJob = Map.groupBy(matchRows, (row) => row.jobId);

        return yield* Effect.forEach(rows, ({ job, triage }) =>
          Effect.gen(function* (): Effect.fn.Return<JobListEntry> {
            const { classifierResults, ...jobFacts } = job;
            const matches = yield* Effect.forEach(
              matchesByJob.get(job.id) ?? [],
              (match): Effect.Effect<JobListMatch> =>
                Effect.gen(function* () {
                  return {
                    resumeId: yield* decodeResumeId(match.resumeId),
                    status: match.status,
                    asOf: match.asOf,
                    summary: yield* summarizeJobMatch(
                      match.criterionAssessments,
                      match.structuredJob,
                    ),
                    classifiers: match.classifiers ?? {},
                  };
                }),
            );
            return {
              job: {
                ...jobFacts,
                id: yield* decodeJobId(jobFacts.id),
                url: new URL(jobFacts.url),
                datePosted: DateTime.fromDateUnsafe(jobFacts.datePosted),
                lastFetchedAt: DateTime.fromDateUnsafe(jobFacts.lastFetchedAt),
              },
              jobClassifiers: classifierResults ?? {},
              seenAt: nullableDateTime(triage.seenAt),
              stage: triage.stage,
              stageChangedAt: nullableDateTime(triage.stageChangedAt),
              archivedAt: nullableDateTime(triage.archivedAt),
              trashedAt: nullableDateTime(triage.trashedAt),
              starredAt: nullableDateTime(triage.starredAt),
              appliedAt: nullableDateTime(triage.appliedAt),
              note: triage.note,
              labelIds: yield* Effect.forEach(labelIdsByJob.get(job.id) ?? [], ({ labelId }) =>
                decodeLabelId(labelId),
              ),
              matches,
            };
          }),
        );
      }),
      findMatch: Effect.fn("findMatch")(function* (userId, resumeId, jobId) {
        const [row] = yield* db
          .select({
            status: resumeVersionJobs.assessmentStatus,
            asOf: resumeVersionJobs.assessedAsOf,
            criterionAssessments: resumeVersionJobs.criterionAssessments,
            structuredJob: jobs.structured,
            structuredResume: resumeVersions.structured,
          })
          .from(resumeVersionJobs)
          .innerJoin(resumeVersions, eq(resumeVersions.id, resumeVersionJobs.resumeVersionId))
          .innerJoin(resumes, originalVersionOfResume)
          .innerJoin(profiles, eq(profiles.id, resumes.profileId))
          .innerJoin(jobs, eq(jobs.id, resumeVersionJobs.jobId))
          .where(
            and(
              eq(resumes.id, resumeId),
              eq(resumeVersionJobs.jobId, jobId),
              eq(profiles.userId, userId),
              isNull(resumes.deletedAt),
              exists(
                db
                  .select({ jobId: profileJobs.jobId })
                  .from(profileJobs)
                  .where(
                    and(
                      eq(profileJobs.profileId, profiles.id),
                      eq(profileJobs.jobId, jobId),
                      isNull(profileJobs.deletedAt),
                    ),
                  ),
              ),
            ),
          )
          .pipe(Effect.orDie);
        if (!row) return yield* new MatchNotFound({ resumeId, jobId });
        const criterionAssessments =
          row.criterionAssessments && (yield* decodeCriterionAssessments(row.criterionAssessments));
        const structuredJob = row.structuredJob && (yield* decodeStructuredJob(row.structuredJob));
        const structuredResume =
          row.structuredResume && (yield* decodeStructuredResume(row.structuredResume));
        const citedResumeLines = new Set(
          criterionAssessments?.flatMap((assessment) => assessment.resumeEvidenceIds),
        );
        return {
          status: row.status,
          asOf: row.asOf,
          criterionAssessments,
          criterions: structuredJob
            ? Object.fromEntries(
                structuredJob.criterions.map(({ id, ...criterion }) => [id, criterion]),
              )
            : null,
          jobEvidence: structuredJob?.evidence ?? {},
          resumeEvidence: Object.fromEntries(
            (structuredResume?.lines ?? [])
              .filter((line) => citedResumeLines.has(line.id))
              .map(({ id, text }) => [id, { text }]),
          ),
        };
      }),
      saveJobLabel: Effect.fn("saveJobLabel")(function* (input) {
        return yield* withJobEntries(input, (tx, _entries, profileId) =>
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
      saveJobSeen: Effect.fn("saveJobSeen")(function* (input) {
        return yield* withJobEntries(input, (tx, entries) =>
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
      saveJobStage: Effect.fn("saveJobStage")(function* (input) {
        return yield* withJobEntries(input, (tx, entries) =>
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
      saveJobStarred: Effect.fn("saveJobStarred")(function* (input) {
        return yield* withJobEntries(input, (tx, entries) =>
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
      saveJobArchived: Effect.fn("saveJobArchived")(function* (input) {
        return yield* withJobEntries(input, (tx, entries) =>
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
      saveJobTrashed: Effect.fn("saveJobTrashed")(function* (input) {
        return yield* withJobEntries(input, (tx, entries) =>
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
      deleteTrashedJobs: Effect.fn("deleteTrashedJobs")(function* (input) {
        const rows = yield* db
          .update(profileJobs)
          .set({ deletedAt: sql`coalesce(${profileJobs.deletedAt}, now())` })
          .where(
            and(
              inArray(
                profileJobs.profileId,
                db
                  .select({ id: profiles.id })
                  .from(profiles)
                  .where(eq(profiles.userId, input.userId)),
              ),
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
      saveJobNote: Effect.fn("saveJobNote")(function* (input) {
        return yield* withJobEntries({ ...input, jobIds: [input.jobId] }, (tx, entries) =>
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
const decodeProfileId = (id: string) =>
  Schema.decodeUnknownEffect(profileIdSchema)(id).pipe(Effect.orDie);
const decodeResumeId = (id: string) =>
  Schema.decodeUnknownEffect(resumeIdSchema)(id).pipe(Effect.orDie);
const decodeLabelId = (id: string) =>
  Schema.decodeUnknownEffect(labelSchema.fields.id)(id).pipe(Effect.orDie);
const decodeStructuredJob = (value: unknown) =>
  Schema.decodeUnknownEffect(structuredJobSchema)(value).pipe(Effect.orDie);
const decodeStructuredResume = (value: unknown) =>
  Schema.decodeUnknownEffect(structuredResumeSchema)(value).pipe(Effect.orDie);
const decodeCriterionAssessments = (value: unknown) =>
  Schema.decodeUnknownEffect(Schema.Array(criterionAssessmentSchema))(value).pipe(Effect.orDie);
