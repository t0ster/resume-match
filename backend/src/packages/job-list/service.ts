/** The job list service, its interface and layer. */
export * as JobList from "./service";

import { Context, Effect, Layer } from "effect";

import { Pipeline } from "#packages/pipeline/service";
import { Postings } from "#packages/postings/service";
import {
  type ProfileId,
  type ResumeVersionId,
  ResumeVersionNotFound,
} from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import type { JobId } from "#packages/structured-job/schema";

import { findJob, findJobEntries, findMatch } from "./lib/job-list";
import { JobListStore } from "./lib/store";
import type * as JobListSchema from "./schema";
import { ArtifactNotFound, JobNotInJobList } from "./schema";

/** Operations on the user's job list and its matches. */
export interface Interface {
  /** The user's labels, oldest first; empty for unknown users. */
  readonly listLabels: (
    input: JobListSchema.ListLabelsInput,
  ) => Effect.Effect<ReadonlyArray<JobListSchema.Label>>;
  /** Creates a label, and the user's profile on its first write; an identical replay returns it. */
  readonly createLabel: (
    input: JobListSchema.CreateLabelInput,
  ) => Effect.Effect<JobListSchema.Label, JobListSchema.LabelAlreadyExists>;
  /** Adds or removes one of the user's labels on jobs of the user's job list, atomically. */
  readonly setJobLabel: (
    input: JobListSchema.SetJobLabelInput,
  ) => Effect.Effect<
    JobListSchema.SetJobLabelOutput,
    JobListSchema.JobNotInJobList | JobListSchema.LabelNotFound
  >;
  /** Marks jobs seen or unseen, atomically; repeats keep existing seen times. */
  readonly setJobSeen: (
    input: JobListSchema.SetJobSeenInput,
  ) => Effect.Effect<JobListSchema.SetJobSeenOutput, JobListSchema.JobNotInJobList>;
  /**
   * Sets jobs' stage and unarchives them, atomically; transitions mark jobs seen and record their
   * time. Applied with a version records it on every job. Then starts matching the jobs not
   * trashed (`Pipeline.classifyJobs`).
   */
  readonly setJobStage: (
    input: JobListSchema.SetJobStageInput,
  ) => Effect.Effect<
    JobListSchema.SetJobStageOutput,
    JobListSchema.JobNotInJobList | ResumeVersionNotFound
  >;
  /** Records or clears the resume version one applied job was applied with; changes nothing else. */
  readonly setAppliedResumeVersion: (
    input: JobListSchema.SetAppliedResumeVersionInput,
  ) => Effect.Effect<
    JobListSchema.SetAppliedResumeVersionOutput,
    JobListSchema.JobNotInJobList | JobListSchema.JobNotApplied | ResumeVersionNotFound
  >;
  /** Stars or unstars jobs, atomically, without marking them seen. */
  readonly setJobStarred: (
    input: JobListSchema.SetJobStarredInput,
  ) => Effect.Effect<JobListSchema.SetJobStarredOutput, JobListSchema.JobNotInJobList>;
  /**
   * Archives or unarchives jobs, atomically; both mark them seen. Unarchiving then starts matching
   * the jobs not trashed (`Pipeline.classifyJobs`).
   */
  readonly setJobArchived: (
    input: JobListSchema.SetJobArchivedInput,
  ) => Effect.Effect<JobListSchema.SetJobArchivedOutput, JobListSchema.JobNotInJobList>;
  /**
   * Moves jobs to trash or restores them, atomically; both mark them seen. Restoring then starts
   * matching the jobs not archived (`Pipeline.classifyJobs`).
   */
  readonly setJobTrashed: (
    input: JobListSchema.SetJobTrashedInput,
  ) => Effect.Effect<JobListSchema.SetJobTrashedOutput, JobListSchema.JobNotInJobList>;
  /** Deletes trashed jobs for good; other jobs are ignored. */
  readonly deleteJobs: (
    input: JobListSchema.DeleteJobsInput,
  ) => Effect.Effect<JobListSchema.DeleteJobsOutput>;
  /** Deletes every job in the user's trash for good. */
  readonly emptyTrash: (
    input: JobListSchema.EmptyTrashInput,
  ) => Effect.Effect<JobListSchema.DeleteJobsOutput>;
  /**
   * Adds an artifact to one job of the user's job list (trashed and archived ones included)
   * without marking it seen; a repeat with the same job and content returns the stored artifact.
   */
  readonly createArtifact: (
    input: JobListSchema.CreateArtifactInput,
  ) => Effect.Effect<
    JobListSchema.Artifact,
    JobListSchema.JobNotInJobList | JobListSchema.ArtifactAlreadyExists
  >;
  /**
   * Replaces one of the user's artifacts' content, kind and direction; last write wins. Artifacts
   * of jobs deleted from the trash are kept but not found.
   */
  readonly updateArtifact: (
    input: JobListSchema.UpdateArtifactInput,
  ) => Effect.Effect<JobListSchema.Artifact, JobListSchema.ArtifactNotFound>;
  /** Deletes one of the user's artifacts for good; repeats succeed. Ignores deleted jobs' artifacts. */
  readonly deleteArtifact: (input: JobListSchema.DeleteArtifactInput) => Effect.Effect<void>;
  /** One job of the user's job list with its Job Markdown, structured job, triage, labels, artifacts and live resumes' matches. */
  readonly getJobEntry: (
    input: JobListSchema.GetJobInput,
  ) => Effect.Effect<JobListSchema.JobEntryDetail, JobListSchema.JobNotInJobList>;
  /** The match of one of the user's resume versions against a job; does not start matching. */
  readonly getMatch: (
    input: JobListSchema.GetMatchInput,
  ) => Effect.Effect<JobListSchema.ResumeMatch, JobListSchema.MatchNotFound>;
  /**
   * One page of the user's job list (offline and unmatched jobs included, deleted entries never)
   * with the page's total and, when requested, its counts; empty for unknown users. Does not start
   * matching.
   */
  readonly listJobEntries: (
    input: JobListSchema.ListJobEntriesInput,
  ) => Effect.Effect<JobListSchema.ListJobEntriesOutput, JobListSchema.InvalidCursor>;
  /**
   * Of `jobIds`, those excluded from the profile's matching: deleted, trashed or archived in its
   * job list. Jobs without an entry are not excluded.
   */
  readonly excludedJobIds: (
    profileId: ProfileId,
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<JobId>>;
  /** Of `profileIds`, those whose job list excludes the job from matching, as `excludedJobIds`. */
  readonly excludedProfileIds: (
    jobId: JobId,
    profileIds: ReadonlyArray<ProfileId>,
  ) => Effect.Effect<ReadonlyArray<ProfileId>>;
}

/**
 * Job list: a user's job list with shared triage, labels and artifacts, and the matches of the
 * user's resumes against its jobs. Owns job list entries, labels, artifacts and copies of postings, job classifier results and match
 * list items, kept current from pipeline's events; resumes come from profile, postings from
 * postings, structured jobs and match details from pipeline. Its deleted, trashed and archived
 * entries are excluded from matching (read by pipeline's `JobExclusions` port); bringing jobs back
 * starts their matching. Infrastructure failures are defects; callers see only the domain errors
 * in `./schema`.
 */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-list/JobList",
) {}

/** Job list backed by its store, Profile, Postings and Pipeline. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* JobListStore.Service;
    const profile = yield* Profile.Service;
    const pipeline = yield* Pipeline.Service;
    const context = yield* Effect.context<
      Profile.Service | JobListStore.Service | Postings.Service | Pipeline.Service
    >();
    /** The user's profile ID; jobs of a user without a profile are not in any job list. */
    const requireProfileId = (userId: Parameters<typeof profile.getProfileId>[0]) =>
      Effect.flatMap(profile.getProfileId(userId), (profileId) =>
        profileId ? Effect.succeed(profileId) : Effect.fail(new JobNotInJobList()),
      );
    /** Fails unless the version is one of the profile's live (non-deleted) versions. */
    const requireLiveVersion = Effect.fnUntraced(function* (
      profileId: ProfileId,
      resumeVersionId: ResumeVersionId,
    ) {
      const versions = yield* profile.listResumeVersions(profileId);
      if (!versions.some((version) => version.resumeVersionId === resumeVersionId))
        return yield* new ResumeVersionNotFound({ resumeVersionId });
    });
    /**
     * After a write that may bring jobs back into matching: starts matching those now included.
     * Every call sends, not only transitions, so a request retried after a failed send re-sends.
     */
    const matchIncluded = Effect.fnUntraced(function* (
      profileId: ProfileId,
      rows: ReadonlyArray<{ jobId: JobId }>,
    ) {
      const jobIds = rows.map(({ jobId }) => jobId);
      const excluded = new Set<string>(yield* store.findExcludedJobIds(profileId, jobIds));
      const included = jobIds.filter((jobId) => !excluded.has(jobId));
      if (included.length > 0) yield* pipeline.classifyJobs(profileId, included);
    });

    return Service.of({
      listLabels: Effect.fn("JobList.listLabels")(function* ({ userId }) {
        const profileId = yield* profile.getProfileId(userId);
        return profileId ? yield* store.listLabels(profileId) : [];
      }),
      createLabel: Effect.fn("JobList.createLabel")(function* ({ userId, id, name, color }) {
        return yield* store.createLabel(yield* profile.ensureProfileId(userId), {
          id,
          name,
          color,
        });
      }),
      setJobLabel: Effect.fn("JobList.setJobLabel")(function* (input) {
        return yield* store.saveJobLabel(yield* requireProfileId(input.userId), input);
      }),
      setJobSeen: Effect.fn("JobList.setJobSeen")(function* (input) {
        return yield* store.saveJobSeen(yield* requireProfileId(input.userId), input);
      }),
      setJobStage: Effect.fn("JobList.setJobStage")(function* (input) {
        const profileId = yield* requireProfileId(input.userId);
        if (input.stage === "applied" && input.appliedResumeVersionId !== undefined)
          yield* requireLiveVersion(profileId, input.appliedResumeVersionId);
        const rows = yield* store.saveJobStage(profileId, input);
        yield* matchIncluded(profileId, rows);
        return rows;
      }),
      setAppliedResumeVersion: Effect.fn("JobList.setAppliedResumeVersion")(function* (input) {
        const profileId = yield* requireProfileId(input.userId);
        if (input.appliedResumeVersionId !== null)
          yield* requireLiveVersion(profileId, input.appliedResumeVersionId);
        return yield* store.saveAppliedResumeVersion(profileId, input);
      }),
      setJobStarred: Effect.fn("JobList.setJobStarred")(function* (input) {
        return yield* store.saveJobStarred(yield* requireProfileId(input.userId), input);
      }),
      setJobArchived: Effect.fn("JobList.setJobArchived")(function* (input) {
        const profileId = yield* requireProfileId(input.userId);
        const rows = yield* store.saveJobArchived(profileId, input);
        if (!input.archived) yield* matchIncluded(profileId, rows);
        return rows;
      }),
      setJobTrashed: Effect.fn("JobList.setJobTrashed")(function* (input) {
        const profileId = yield* requireProfileId(input.userId);
        const rows = yield* store.saveJobTrashed(profileId, input);
        if (!input.trashed) yield* matchIncluded(profileId, rows);
        return rows;
      }),
      deleteJobs: Effect.fn("JobList.deleteJobs")(function* (input) {
        const profileId = yield* profile.getProfileId(input.userId);
        return profileId ? yield* store.deleteTrashedJobs(profileId, input) : [];
      }),
      emptyTrash: Effect.fn("JobList.emptyTrash")(function* (input) {
        const profileId = yield* profile.getProfileId(input.userId);
        return profileId ? yield* store.deleteTrashedJobs(profileId, {}) : [];
      }),
      createArtifact: Effect.fn("JobList.createArtifact")(function* (input) {
        return yield* store.createArtifact(yield* requireProfileId(input.userId), input);
      }),
      updateArtifact: Effect.fn("JobList.updateArtifact")(function* (input) {
        const profileId = yield* profile.getProfileId(input.userId);
        if (!profileId) return yield* new ArtifactNotFound({ id: input.id });
        return yield* store.updateArtifact(profileId, input);
      }),
      deleteArtifact: Effect.fn("JobList.deleteArtifact")(function* ({ userId, id }) {
        const profileId = yield* profile.getProfileId(userId);
        if (profileId) yield* store.deleteArtifact(profileId, id);
      }),
      getJobEntry: Effect.fn("JobList.getJobEntry")(({ userId, jobId }) =>
        findJob(userId, jobId).pipe(Effect.provide(context)),
      ),
      getMatch: Effect.fn("JobList.getMatch")(({ userId, resumeVersionId, jobId }) =>
        findMatch(userId, resumeVersionId, jobId).pipe(Effect.provide(context)),
      ),
      listJobEntries: Effect.fn("JobList.listJobEntries")((input) =>
        findJobEntries(input).pipe(Effect.provide(context)),
      ),
      excludedJobIds: Effect.fn("JobList.excludedJobIds")((profileId, jobIds) =>
        store.findExcludedJobIds(profileId, jobIds),
      ),
      excludedProfileIds: Effect.fn("JobList.excludedProfileIds")((jobId, profileIds) =>
        store.findExcludedProfileIds(jobId, profileIds),
      ),
    });
  }),
).pipe(
  Layer.provide(Layer.mergeAll(JobListStore.layer, Profile.layer, Postings.layer, Pipeline.layer)),
);
