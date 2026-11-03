/**
 * Handjob: a user's job list with shared triage, and matches of the user's resumes against jobs,
 * with their evidence. Triage is shared by all the user's resumes. Infrastructure failures are
 * defects; callers see only the domain errors in `./schema`.
 */
export * as Handjob from "./service";

import { Context, Effect, Layer } from "effect";

import { HandjobStore } from "./lib/store";
import type * as HandjobSchema from "./schema";

export interface Interface {
  /** The user's labels, oldest first; empty for unknown users. */
  readonly listLabels: (
    input: HandjobSchema.ListLabelsInput,
  ) => Effect.Effect<ReadonlyArray<HandjobSchema.Label>>;
  /** Creates a label, and the user's profile on its first write. */
  readonly createLabel: (
    input: HandjobSchema.CreateLabelInput,
  ) => Effect.Effect<HandjobSchema.Label>;
  /** Adds or removes one of the user's labels on jobs of the user's job list, atomically. */
  readonly setJobLabel: (
    input: HandjobSchema.SetJobLabelInput,
  ) => Effect.Effect<
    HandjobSchema.SetJobLabelOutput,
    HandjobSchema.JobNotInJobList | HandjobSchema.LabelNotFound
  >;
  /** Marks jobs seen or unseen, atomically; repeats keep existing seen times. */
  readonly setJobSeen: (
    input: HandjobSchema.SetJobSeenInput,
  ) => Effect.Effect<HandjobSchema.SetJobSeenOutput, HandjobSchema.JobNotInJobList>;
  /** Sets jobs' stage, atomically; transitions mark jobs seen and record their time. */
  readonly setJobStage: (
    input: HandjobSchema.SetJobStageInput,
  ) => Effect.Effect<HandjobSchema.SetJobStageOutput, HandjobSchema.JobNotInJobList>;
  /** Stars or unstars jobs, atomically, without marking them seen. */
  readonly setJobStarred: (
    input: HandjobSchema.SetJobStarredInput,
  ) => Effect.Effect<HandjobSchema.SetJobStarredOutput, HandjobSchema.JobNotInJobList>;
  /** Archives or unarchives jobs, atomically; both mark them seen. */
  readonly setJobArchived: (
    input: HandjobSchema.SetJobArchivedInput,
  ) => Effect.Effect<HandjobSchema.SetJobArchivedOutput, HandjobSchema.JobNotInJobList>;
  /** Moves jobs to trash or restores them, atomically; both mark them seen. */
  readonly setJobTrashed: (
    input: HandjobSchema.SetJobTrashedInput,
  ) => Effect.Effect<HandjobSchema.SetJobTrashedOutput, HandjobSchema.JobNotInJobList>;
  /** Deletes trashed jobs for good; other jobs are ignored. */
  readonly deleteJobs: (
    input: HandjobSchema.DeleteJobsInput,
  ) => Effect.Effect<HandjobSchema.DeleteJobsOutput>;
  /** Deletes every job in the user's trash for good. */
  readonly emptyTrash: (
    input: HandjobSchema.EmptyTrashInput,
  ) => Effect.Effect<HandjobSchema.DeleteJobsOutput>;
  /** Saves the user's note on one job without marking it seen; blank text clears it. */
  readonly setJobNote: (
    input: HandjobSchema.SetJobNoteInput,
  ) => Effect.Effect<HandjobSchema.SetJobNoteOutput, HandjobSchema.JobNotInJobList>;
  /** One job of the user's job list with the user's note and job classifiers. */
  readonly getJob: (
    input: HandjobSchema.GetJobInput,
  ) => Effect.Effect<HandjobSchema.GetJobOutput, HandjobSchema.JobNotInJobList>;
  /** The match of one of the user's resumes against a job; does not start matching. */
  readonly getMatch: (
    input: HandjobSchema.GetMatchInput,
  ) => Effect.Effect<HandjobSchema.Match, HandjobSchema.MatchNotFound>;
  /**
   * The user's whole job list, including trashed and offline jobs but not deleted ones and jobs without matches, newest
   * posting first, then by job ID; empty for unknown users. Each entry holds the matches of the
   * user's resumes that are not deleted. Does not start matching.
   */
  readonly listJobEntries: (
    input: HandjobSchema.ListJobEntriesInput,
  ) => Effect.Effect<HandjobSchema.ListJobEntriesOutput>;
}

export class Service extends Context.Service<Service, Interface>()(
  "resume-match/handjob/Handjob",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* HandjobStore.Service;

    return Service.of({
      listLabels: Effect.fn("Handjob.listLabels")((input) => store.listLabels(input)),
      createLabel: Effect.fn("Handjob.createLabel")((input) => store.createLabel(input)),
      setJobLabel: Effect.fn("Handjob.setJobLabel")((input) => store.saveJobLabel(input)),
      setJobSeen: Effect.fn("Handjob.setJobSeen")((input) => store.saveJobSeen(input)),
      setJobStage: Effect.fn("Handjob.setJobStage")((input) => store.saveJobStage(input)),
      setJobStarred: Effect.fn("Handjob.setJobStarred")((input) => store.saveJobStarred(input)),
      setJobArchived: Effect.fn("Handjob.setJobArchived")((input) => store.saveJobArchived(input)),
      setJobTrashed: Effect.fn("Handjob.setJobTrashed")((input) => store.saveJobTrashed(input)),
      deleteJobs: Effect.fn("Handjob.deleteJobs")((input) => store.deleteTrashedJobs(input)),
      emptyTrash: Effect.fn("Handjob.emptyTrash")((input) => store.deleteTrashedJobs(input)),
      setJobNote: Effect.fn("Handjob.setJobNote")((input) => store.saveJobNote(input)),
      getJob: Effect.fn("Handjob.getJob")(({ userId, jobId }) => store.findJob(userId, jobId)),
      getMatch: Effect.fn("Handjob.getMatch")(({ userId, resumeId, jobId }) =>
        store.findMatch(userId, resumeId, jobId),
      ),
      listJobEntries: Effect.fn("Handjob.listJobEntries")(({ userId }) =>
        store.findJobEntries(userId),
      ),
    });
  }),
).pipe(Layer.provide(HandjobStore.layer));
