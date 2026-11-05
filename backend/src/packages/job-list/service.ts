/** The job list service, its interface and layer. */
export * as JobList from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import { Postings } from "#packages/postings/service";
import { Profile } from "#packages/profile/service";

import { findJob, findJobEntries, findMatch } from "./lib/job-list";
import { JobListStore } from "./lib/store";
import { JobListRestate } from "./restate";
import type * as JobListSchema from "./schema";
import { JobNotInJobList } from "./schema";

/** Operations on the user's job list, matches and URL imports. */
export interface Interface {
  /** The user's labels, oldest first; empty for unknown users. */
  readonly listLabels: (
    input: JobListSchema.ListLabelsInput,
  ) => Effect.Effect<ReadonlyArray<JobListSchema.Label>>;
  /** Creates a label, and the user's profile on its first write. */
  readonly createLabel: (
    input: JobListSchema.CreateLabelInput,
  ) => Effect.Effect<JobListSchema.Label>;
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
  /** Sets jobs' stage, atomically; transitions mark jobs seen and record their time. */
  readonly setJobStage: (
    input: JobListSchema.SetJobStageInput,
  ) => Effect.Effect<JobListSchema.SetJobStageOutput, JobListSchema.JobNotInJobList>;
  /** Stars or unstars jobs, atomically, without marking them seen. */
  readonly setJobStarred: (
    input: JobListSchema.SetJobStarredInput,
  ) => Effect.Effect<JobListSchema.SetJobStarredOutput, JobListSchema.JobNotInJobList>;
  /** Archives or unarchives jobs, atomically; both mark them seen. */
  readonly setJobArchived: (
    input: JobListSchema.SetJobArchivedInput,
  ) => Effect.Effect<JobListSchema.SetJobArchivedOutput, JobListSchema.JobNotInJobList>;
  /** Moves jobs to trash or restores them, atomically; both mark them seen. */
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
  /** Saves the user's note on one job without marking it seen; blank text clears it. */
  readonly setJobNote: (
    input: JobListSchema.SetJobNoteInput,
  ) => Effect.Effect<JobListSchema.SetJobNoteOutput, JobListSchema.JobNotInJobList>;
  /** One job of the user's job list with the user's triage, labels and ready resumes' matches. */
  readonly getJob: (
    input: JobListSchema.GetJobInput,
  ) => Effect.Effect<JobListSchema.GetJobOutput, JobListSchema.JobNotInJobList>;
  /** The match of one of the user's resumes against a job; does not start matching. */
  readonly getMatch: (
    input: JobListSchema.GetMatchInput,
  ) => Effect.Effect<JobListSchema.Match, JobListSchema.MatchNotFound>;
  /**
   * One page of the user's job list (offline and unmatched jobs included, deleted entries never)
   * with the page's total and, when requested, its counts; empty for unknown users. Each entry
   * holds the matches of the user's ready resumes. Does not start matching.
   */
  readonly listJobEntries: (
    input: JobListSchema.ListJobEntriesInput,
  ) => Effect.Effect<JobListSchema.ListJobEntriesOutput, JobListSchema.InvalidCursor>;
  /**
   * Starts importing URLs for the user and returns without waiting; the batch is listed at once.
   * Resubmitting a listed batch ID starts nothing; the first submission's URLs win.
   */
  readonly importUrls: (
    input: JobListSchema.ImportUrlsInput,
  ) => Effect.Effect<JobListSchema.ImportUrlsOutput>;
  /** The user's import batches, newest submission first: running, and recently finished. */
  readonly listImports: (
    input: JobListSchema.ListImportsInput,
  ) => Effect.Effect<ReadonlyArray<JobListSchema.ImportBatch>>;
}

/**
 * Job list: a user's job list with shared triage and labels, matches of the user's resumes
 * against jobs with their evidence, and URL imports that fetch and save jobs. Owns job
 * list entries, matches and labels; resumes come from profile, jobs from postings. Imports and
 * matching run on Restate; those operations return once started. Infrastructure failures are
 * defects; callers see only the domain errors in `./schema`.
 */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-list/JobList",
) {}

/** Job list backed by its store, Profile, Postings and Restate ingress clients. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* JobListStore.Service;
    const profile = yield* Profile.Service;
    const context = yield* Effect.context<
      Profile.Service | JobListStore.Service | Postings.Service
    >();
    // Bound to the process transport (ingress): calls are never journaled, even inside a handler.
    const jobImports = Restate.Client.orDie(yield* Restate.makeClient(JobListRestate.JobImports));
    /** The user's profile ID; jobs of a user without a profile are not in any job list. */
    const requireProfileId = (userId: Parameters<typeof profile.findProfileId>[0]) =>
      Effect.flatMap(profile.findProfileId(userId), (profileId) =>
        profileId ? Effect.succeed(profileId) : Effect.fail(new JobNotInJobList()),
      );

    return Service.of({
      listLabels: Effect.fn("JobList.listLabels")(function* ({ userId }) {
        const profileId = yield* profile.findProfileId(userId);
        return profileId ? yield* store.listLabels(profileId) : [];
      }),
      createLabel: Effect.fn("JobList.createLabel")(function* ({ userId, name, color }) {
        return yield* store.createLabel(yield* profile.ensureProfileId(userId), { name, color });
      }),
      setJobLabel: Effect.fn("JobList.setJobLabel")(function* (input) {
        return yield* store.saveJobLabel(yield* requireProfileId(input.userId), input);
      }),
      setJobSeen: Effect.fn("JobList.setJobSeen")(function* (input) {
        return yield* store.saveJobSeen(yield* requireProfileId(input.userId), input);
      }),
      setJobStage: Effect.fn("JobList.setJobStage")(function* (input) {
        return yield* store.saveJobStage(yield* requireProfileId(input.userId), input);
      }),
      setJobStarred: Effect.fn("JobList.setJobStarred")(function* (input) {
        return yield* store.saveJobStarred(yield* requireProfileId(input.userId), input);
      }),
      setJobArchived: Effect.fn("JobList.setJobArchived")(function* (input) {
        return yield* store.saveJobArchived(yield* requireProfileId(input.userId), input);
      }),
      setJobTrashed: Effect.fn("JobList.setJobTrashed")(function* (input) {
        return yield* store.saveJobTrashed(yield* requireProfileId(input.userId), input);
      }),
      deleteJobs: Effect.fn("JobList.deleteJobs")(function* (input) {
        const profileId = yield* profile.findProfileId(input.userId);
        return profileId ? yield* store.deleteTrashedJobs(profileId, input) : [];
      }),
      emptyTrash: Effect.fn("JobList.emptyTrash")(function* (input) {
        const profileId = yield* profile.findProfileId(input.userId);
        return profileId ? yield* store.deleteTrashedJobs(profileId, {}) : [];
      }),
      setJobNote: Effect.fn("JobList.setJobNote")(function* (input) {
        return yield* store.saveJobNote(yield* requireProfileId(input.userId), input);
      }),
      getJob: Effect.fn("JobList.getJob")(({ userId, jobId }) =>
        findJob(userId, jobId).pipe(Effect.provide(context)),
      ),
      getMatch: Effect.fn("JobList.getMatch")(({ userId, resumeId, jobId }) =>
        findMatch(userId, resumeId, jobId).pipe(Effect.provide(context)),
      ),
      listJobEntries: Effect.fn("JobList.listJobEntries")((input) =>
        findJobEntries(input).pipe(Effect.provide(context)),
      ),
      importUrls: Effect.fn("JobList.importUrls")(({ userId, ...input }) =>
        jobImports.key(userId).importUrls(input),
      ),
      listImports: Effect.fn("JobList.listImports")(({ userId }) =>
        jobImports.key(userId).listImports(undefined),
      ),
    });
  }),
).pipe(Layer.provide(Layer.mergeAll(JobListStore.layer, Profile.layer, Postings.layer)));
