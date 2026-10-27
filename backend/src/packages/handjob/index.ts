import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
/**
 * Handjob: a user's job list with shared triage, and matches of the user's resumes against jobs,
 * with their evidence.
 * @packageDocumentation
 */
import { Effect } from "effect";

import { InvalidInputError, NotFoundError, parseInputEffect } from "#lib/errors";
import type { DatabaseError } from "#packages/db/effect-database";

export { HandjobStore, handjobStoreLayer } from "./lib/store";
import { HandjobStore } from "./lib/store";
import {
  type Label,
  type ListLabelsInput,
  type CreateLabelInput,
  listLabelsInputSchema,
  createLabelInputSchema,
  type SetJobLabelOutput,
  setJobLabelInputSchema,
  type SetJobLabelInput,
  getJobInputSchema,
  getMatchInputSchema,
  listJobEntriesInputSchema,
  setJobSeenInputSchema,
  setJobStageInputSchema,
  setJobStarredInputSchema,
  setJobHiddenInputSchema,
  setJobNoteInputSchema,
  type SetJobSeenInput,
  type SetJobSeenOutput,
  type SetJobStageInput,
  type SetJobStageOutput,
  type SetJobStarredInput,
  type SetJobStarredOutput,
  type SetJobHiddenInput,
  type SetJobHiddenOutput,
  type SetJobNoteInput,
  type SetJobNoteOutput,
  type GetJobInput,
  type GetJobOutput,
  type GetMatchInput,
  type Match,
  type ListJobEntriesInput,
  type ListJobEntriesOutput,
} from "./schema";

/** Lists only the caller's labels; unknown profiles have an empty catalog. Invalid input fails with InvalidInputError. */
export const listLabels = Effect.fn("Handjob.listLabels")(function* (
  input: ListLabelsInput,
): Effect.fn.Return<readonly Label[], InvalidInputError | EffectDrizzleQueryError, HandjobStore> {
  const parsed = yield* parseInputEffect(listLabelsInputSchema, input);
  return yield* (yield* HandjobStore).listLabels(parsed);
});

/** Creates a profile-owned label and the profile on its first write. Invalid input fails with InvalidInputError. */
export const createLabel = Effect.fn("Handjob.createLabel")(function* (
  input: CreateLabelInput,
): Effect.fn.Return<Label, InvalidInputError | DatabaseError, HandjobStore> {
  const parsed = yield* parseInputEffect(createLabelInputSchema, input);
  return yield* (yield* HandjobStore).createLabel(parsed);
});

/** Sets shared job label membership atomically; invalid input, missing ownership and storage failure are typed. */
export const setJobLabel = Effect.fn("Handjob.setJobLabel")(function* (
  input: SetJobLabelInput,
): Effect.fn.Return<
  SetJobLabelOutput,
  InvalidInputError | NotFoundError | DatabaseError,
  HandjobStore
> {
  const parsed = yield* parseInputEffect(setJobLabelInputSchema, input);
  return yield* (yield* HandjobStore).saveJobLabel(parsed);
});

/**
 * Marks jobs of the user's job list seen or unseen atomically; repeats retain existing seen times.
 * Invalid input fails with InvalidInputError; jobs outside the user's job list fail with NotFoundError.
 */
export const setJobSeen = Effect.fn("Handjob.setJobSeen")(function* (
  input: SetJobSeenInput,
): Effect.fn.Return<
  SetJobSeenOutput,
  InvalidInputError | NotFoundError | DatabaseError,
  HandjobStore
> {
  return yield* (yield* HandjobStore).saveJobSeen(
    yield* parseInputEffect(setJobSeenInputSchema, input),
  );
});

/**
 * Sets jobs' stage atomically, marking transitions seen and recording their time.
 * Invalid input fails with InvalidInputError; jobs outside the user's job list fail with NotFoundError.
 */
export const setJobStage = Effect.fn("Handjob.setJobStage")(function* (
  input: SetJobStageInput,
): Effect.fn.Return<
  SetJobStageOutput,
  InvalidInputError | NotFoundError | DatabaseError,
  HandjobStore
> {
  return yield* (yield* HandjobStore).saveJobStage(
    yield* parseInputEffect(setJobStageInputSchema, input),
  );
});

/**
 * Stars or unstars jobs of the user's job list atomically, without marking them seen.
 * Invalid input fails with InvalidInputError; jobs outside the user's job list fail with NotFoundError.
 */
export const setJobStarred = Effect.fn("Handjob.setJobStarred")(function* (
  input: SetJobStarredInput,
): Effect.fn.Return<
  SetJobStarredOutput,
  InvalidInputError | NotFoundError | DatabaseError,
  HandjobStore
> {
  return yield* (yield* HandjobStore).saveJobStarred(
    yield* parseInputEffect(setJobStarredInputSchema, input),
  );
});

/**
 * Hides or restores jobs of the user's job list atomically; both actions mark them seen.
 * Invalid input fails with InvalidInputError; jobs outside the user's job list fail with NotFoundError.
 */
export const setJobHidden = Effect.fn("Handjob.setJobHidden")(function* (
  input: SetJobHiddenInput,
): Effect.fn.Return<
  SetJobHiddenOutput,
  InvalidInputError | NotFoundError | DatabaseError,
  HandjobStore
> {
  return yield* (yield* HandjobStore).saveJobHidden(
    yield* parseInputEffect(setJobHiddenInputSchema, input),
  );
});

/**
 * Saves the note on one job of the user's job list without marking seen; blank text clears the note.
 * Invalid input fails with InvalidInputError; a job outside the user's job list fails with NotFoundError.
 */
export const setJobNote = Effect.fn("Handjob.setJobNote")(function* (
  input: SetJobNoteInput,
): Effect.fn.Return<
  SetJobNoteOutput,
  InvalidInputError | NotFoundError | DatabaseError,
  HandjobStore
> {
  return yield* (yield* HandjobStore).saveJobNote(
    yield* parseInputEffect(setJobNoteInputSchema, input),
  );
});

/**
 * Reads the full job, the user's note and job-only classifiers without triggering matching.
 * Parses input before querying; invalid input fails with InvalidInputError.
 * Fails with NotFoundError when the job is not in the user's job list.
 */
export const getJob = Effect.fn("Handjob.getJob")(function* (
  input: GetJobInput,
): Effect.fn.Return<
  GetJobOutput,
  InvalidInputError | NotFoundError | EffectDrizzleQueryError,
  HandjobStore
> {
  const { userId, jobId } = yield* parseInputEffect(getJobInputSchema, input);
  const job = yield* (yield* HandjobStore).findJob(userId, jobId);
  if (job === undefined) return yield* Effect.fail(new NotFoundError("Job not found"));
  return job;
});

/**
 * Lists the user's job list, including hidden/offline jobs, jobs without matches and processing
 * matches; each entry holds the matches of the user's resumes that are not deleted. Orders by
 * posting date descending, then job ID ascending; no pagination. Returns [] for an empty list or
 * unknown user. Does not trigger matching. Parses input before querying; invalid input fails
 * with InvalidInputError.
 */
export const listJobEntries = Effect.fn("Handjob.listJobEntries")(function* (
  input: ListJobEntriesInput,
): Effect.fn.Return<ListJobEntriesOutput, InvalidInputError | DatabaseError, HandjobStore> {
  const { userId } = yield* parseInputEffect(listJobEntriesInputSchema, input);
  return yield* (yield* HandjobStore).findJobEntries(userId);
});

/**
 * The match of one of the user's resumes against a job. Parses input before querying;
 * invalid input fails with InvalidInputError.
 * Fails with NotFoundError when the resume is unavailable to the user or the job was never matched.
 */
export const getMatch = Effect.fn("Handjob.getMatch")(function* (
  input: GetMatchInput,
): Effect.fn.Return<
  Match,
  InvalidInputError | NotFoundError | EffectDrizzleQueryError,
  HandjobStore
> {
  const { userId, resumeId, jobId } = yield* parseInputEffect(getMatchInputSchema, input);
  const match = yield* (yield* HandjobStore).findMatch(userId, resumeId, jobId);
  if (match === undefined) return yield* Effect.fail(new NotFoundError("Match not found"));
  return match;
});
