/** The job search service, its interface and layer. */
export * as JobSearch from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import { JobCatalog } from "#packages/job-catalog/service";
import type { ResumeNotFound, ResumeNotReady } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";

import { findJob, findJobEntries, findMatch } from "./lib/job-list";
import { JobSearchStore } from "./lib/store";
import { JobSearchRestate } from "./restate";
import type * as JobSearchSchema from "./schema";
import { JobNotInJobList } from "./schema";

/** Operations on the user's job list, matches and URL imports. */
export interface Interface {
  /** The user's labels, oldest first; empty for unknown users. */
  readonly listLabels: (
    input: JobSearchSchema.ListLabelsInput,
  ) => Effect.Effect<ReadonlyArray<JobSearchSchema.Label>>;
  /** Creates a label, and the user's profile on its first write. */
  readonly createLabel: (
    input: JobSearchSchema.CreateLabelInput,
  ) => Effect.Effect<JobSearchSchema.Label>;
  /** Adds or removes one of the user's labels on jobs of the user's job list, atomically. */
  readonly setJobLabel: (
    input: JobSearchSchema.SetJobLabelInput,
  ) => Effect.Effect<
    JobSearchSchema.SetJobLabelOutput,
    JobSearchSchema.JobNotInJobList | JobSearchSchema.LabelNotFound
  >;
  /** Marks jobs seen or unseen, atomically; repeats keep existing seen times. */
  readonly setJobSeen: (
    input: JobSearchSchema.SetJobSeenInput,
  ) => Effect.Effect<JobSearchSchema.SetJobSeenOutput, JobSearchSchema.JobNotInJobList>;
  /** Sets jobs' stage, atomically; transitions mark jobs seen and record their time. */
  readonly setJobStage: (
    input: JobSearchSchema.SetJobStageInput,
  ) => Effect.Effect<JobSearchSchema.SetJobStageOutput, JobSearchSchema.JobNotInJobList>;
  /** Stars or unstars jobs, atomically, without marking them seen. */
  readonly setJobStarred: (
    input: JobSearchSchema.SetJobStarredInput,
  ) => Effect.Effect<JobSearchSchema.SetJobStarredOutput, JobSearchSchema.JobNotInJobList>;
  /** Archives or unarchives jobs, atomically; both mark them seen. */
  readonly setJobArchived: (
    input: JobSearchSchema.SetJobArchivedInput,
  ) => Effect.Effect<JobSearchSchema.SetJobArchivedOutput, JobSearchSchema.JobNotInJobList>;
  /** Moves jobs to trash or restores them, atomically; both mark them seen. */
  readonly setJobTrashed: (
    input: JobSearchSchema.SetJobTrashedInput,
  ) => Effect.Effect<JobSearchSchema.SetJobTrashedOutput, JobSearchSchema.JobNotInJobList>;
  /** Deletes trashed jobs for good; other jobs are ignored. */
  readonly deleteJobs: (
    input: JobSearchSchema.DeleteJobsInput,
  ) => Effect.Effect<JobSearchSchema.DeleteJobsOutput>;
  /** Deletes every job in the user's trash for good. */
  readonly emptyTrash: (
    input: JobSearchSchema.EmptyTrashInput,
  ) => Effect.Effect<JobSearchSchema.DeleteJobsOutput>;
  /** Saves the user's note on one job without marking it seen; blank text clears it. */
  readonly setJobNote: (
    input: JobSearchSchema.SetJobNoteInput,
  ) => Effect.Effect<JobSearchSchema.SetJobNoteOutput, JobSearchSchema.JobNotInJobList>;
  /** One job of the user's job list with the user's triage, labels and ready resumes' matches. */
  readonly getJob: (
    input: JobSearchSchema.GetJobInput,
  ) => Effect.Effect<JobSearchSchema.GetJobOutput, JobSearchSchema.JobNotInJobList>;
  /** The match of one of the user's resumes against a job; does not start matching. */
  readonly getMatch: (
    input: JobSearchSchema.GetMatchInput,
  ) => Effect.Effect<JobSearchSchema.Match, JobSearchSchema.MatchNotFound>;
  /**
   * One page of the user's job list (offline and unmatched jobs included, deleted entries never)
   * with the page's total and, when requested, its counts; empty for unknown users. Each entry
   * holds the matches of the user's ready resumes. Does not start matching.
   */
  readonly listJobEntries: (
    input: JobSearchSchema.ListJobEntriesInput,
  ) => Effect.Effect<JobSearchSchema.ListJobEntriesOutput, JobSearchSchema.InvalidCursor>;
  /**
   * Starts importing URLs for the user and returns without waiting; the batch is listed at once.
   * Resubmitting a listed batch ID starts nothing; the first submission's URLs win.
   */
  readonly importUrls: (
    input: JobSearchSchema.ImportUrlsInput,
  ) => Effect.Effect<JobSearchSchema.ImportUrlsOutput>;
  /** The user's import batches, newest submission first: running, and recently finished. */
  readonly listImports: (
    input: JobSearchSchema.ListImportsInput,
  ) => Effect.Effect<ReadonlyArray<JobSearchSchema.ImportBatch>>;
  /**
   * Starts matching a prepared job against one of the user's ready resumes, recomputing stored
   * results; each match's outcome appears in the job list.
   */
  readonly recomputeMatch: (
    input: JobSearchSchema.RecomputeMatchInput,
  ) => Effect.Effect<void, ResumeNotFound | ResumeNotReady | JobSearchSchema.JobNotPrepared>;
}

/**
 * Job search: a user's job list with shared triage and labels, matches of the user's resumes
 * against jobs with their evidence, and URL imports that fetch, prepare and match jobs. Owns job
 * list entries, matches and labels; resumes come from profile, jobs from job-catalog. Imports and
 * matching run on Restate; those operations return once started. Infrastructure failures are
 * defects; callers see only the domain errors in `./schema`.
 */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-search/JobSearch",
) {}

/** Job search backed by its store, Profile, JobCatalog and Restate ingress clients. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* JobSearchStore.Service;
    const profile = yield* Profile.Service;
    const context = yield* Effect.context<
      Profile.Service | JobSearchStore.Service | JobCatalog.Service
    >();
    // Bound to the process transport (ingress): calls are never journaled, even inside a handler.
    const jobImports = Restate.Client.orDie(yield* Restate.makeClient(JobSearchRestate.JobImports));
    const matchRecomputation = Restate.Client.orDie(
      yield* Restate.makeClient(JobSearchRestate.MatchRecomputation),
    );
    /** The user's profile ID; jobs of a user without a profile are not in any job list. */
    const requireProfileId = (userId: Parameters<typeof profile.findProfileId>[0]) =>
      Effect.flatMap(profile.findProfileId(userId), (profileId) =>
        profileId ? Effect.succeed(profileId) : Effect.fail(new JobNotInJobList()),
      );

    return Service.of({
      listLabels: Effect.fn("JobSearch.listLabels")(function* ({ userId }) {
        const profileId = yield* profile.findProfileId(userId);
        return profileId ? yield* store.listLabels(profileId) : [];
      }),
      createLabel: Effect.fn("JobSearch.createLabel")(function* ({ userId, name, color }) {
        return yield* store.createLabel(yield* profile.ensureProfileId(userId), { name, color });
      }),
      setJobLabel: Effect.fn("JobSearch.setJobLabel")(function* (input) {
        return yield* store.saveJobLabel(yield* requireProfileId(input.userId), input);
      }),
      setJobSeen: Effect.fn("JobSearch.setJobSeen")(function* (input) {
        return yield* store.saveJobSeen(yield* requireProfileId(input.userId), input);
      }),
      setJobStage: Effect.fn("JobSearch.setJobStage")(function* (input) {
        return yield* store.saveJobStage(yield* requireProfileId(input.userId), input);
      }),
      setJobStarred: Effect.fn("JobSearch.setJobStarred")(function* (input) {
        return yield* store.saveJobStarred(yield* requireProfileId(input.userId), input);
      }),
      setJobArchived: Effect.fn("JobSearch.setJobArchived")(function* (input) {
        return yield* store.saveJobArchived(yield* requireProfileId(input.userId), input);
      }),
      setJobTrashed: Effect.fn("JobSearch.setJobTrashed")(function* (input) {
        return yield* store.saveJobTrashed(yield* requireProfileId(input.userId), input);
      }),
      deleteJobs: Effect.fn("JobSearch.deleteJobs")(function* (input) {
        const profileId = yield* profile.findProfileId(input.userId);
        return profileId ? yield* store.deleteTrashedJobs(profileId, input) : [];
      }),
      emptyTrash: Effect.fn("JobSearch.emptyTrash")(function* (input) {
        const profileId = yield* profile.findProfileId(input.userId);
        return profileId ? yield* store.deleteTrashedJobs(profileId, {}) : [];
      }),
      setJobNote: Effect.fn("JobSearch.setJobNote")(function* (input) {
        return yield* store.saveJobNote(yield* requireProfileId(input.userId), input);
      }),
      getJob: Effect.fn("JobSearch.getJob")(({ userId, jobId }) =>
        findJob(userId, jobId).pipe(Effect.provide(context)),
      ),
      getMatch: Effect.fn("JobSearch.getMatch")(({ userId, resumeId, jobId }) =>
        findMatch(userId, resumeId, jobId).pipe(Effect.provide(context)),
      ),
      listJobEntries: Effect.fn("JobSearch.listJobEntries")((input) =>
        findJobEntries(input).pipe(Effect.provide(context)),
      ),
      importUrls: Effect.fn("JobSearch.importUrls")(({ userId, ...input }) =>
        jobImports.key(userId).importUrls(input),
      ),
      listImports: Effect.fn("JobSearch.listImports")(({ userId }) =>
        jobImports.key(userId).listImports(undefined),
      ),
      recomputeMatch: Effect.fn("JobSearch.recomputeMatch")((input) =>
        matchRecomputation.start(input),
      ),
    });
  }),
).pipe(Layer.provide(Layer.mergeAll(JobSearchStore.layer, Profile.layer, JobCatalog.layer)));
