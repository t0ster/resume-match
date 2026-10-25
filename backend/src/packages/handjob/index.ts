/**
 * Handjob: a user's job list with shared triage, and matches of the user's resumes against jobs,
 * with their evidence.
 * @packageDocumentation
 */
import { Effect } from "effect";

import { InvalidInputError, NotFoundError, parseInput } from "#lib/errors";

import { LabelStoreFailed } from "./lib/labels";

export { createLabel, listLabels } from "./lib/labels";

import {
  saveJobLabel,
  findJob,
  findJobEntries,
  findMatch,
  saveJobSeen,
  saveJobStage,
  saveJobStarred,
  saveJobHidden,
  saveJobNote,
} from "./lib/store";
import {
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

/** Sets shared job label membership atomically; invalid input, missing ownership and storage failure are typed. */
export const setJobLabel = Effect.fn("Handjob.setJobLabel")(function* (input: SetJobLabelInput) {
  const parsed = setJobLabelInputSchema.safeParse(input);
  if (!parsed.success) return yield* Effect.fail(new InvalidInputError({ cause: parsed.error }));
  return yield* Effect.tryPromise({
    try: () => saveJobLabel(parsed.data),
    catch: (cause) =>
      cause instanceof NotFoundError
        ? cause
        : new LabelStoreFailed({ operation: "setJobLabel", cause }),
  });
});

/**
 * Marks jobs of the user's job list seen or unseen atomically; repeats retain existing seen times.
 * Invalid input rejects with InvalidInputError; jobs outside the user's job list reject with NotFoundError.
 */
export async function setJobSeen(input: SetJobSeenInput): Promise<SetJobSeenOutput> {
  return saveJobSeen(parseInput(setJobSeenInputSchema, input));
}

/**
 * Sets jobs' stage atomically, marking transitions seen and recording their time.
 * Invalid input rejects with InvalidInputError; jobs outside the user's job list reject with NotFoundError.
 */
export async function setJobStage(input: SetJobStageInput): Promise<SetJobStageOutput> {
  return saveJobStage(parseInput(setJobStageInputSchema, input));
}

/**
 * Stars or unstars jobs of the user's job list atomically, without marking them seen.
 * Invalid input rejects with InvalidInputError; jobs outside the user's job list reject with NotFoundError.
 */
export async function setJobStarred(input: SetJobStarredInput): Promise<SetJobStarredOutput> {
  return saveJobStarred(parseInput(setJobStarredInputSchema, input));
}

/**
 * Hides or restores jobs of the user's job list atomically; both actions mark them seen.
 * Invalid input rejects with InvalidInputError; jobs outside the user's job list reject with NotFoundError.
 */
export async function setJobHidden(input: SetJobHiddenInput): Promise<SetJobHiddenOutput> {
  return saveJobHidden(parseInput(setJobHiddenInputSchema, input));
}

/**
 * Saves the note on one job of the user's job list without marking seen; blank text clears the note.
 * Invalid input rejects with InvalidInputError; a job outside the user's job list rejects with NotFoundError.
 */
export async function setJobNote(input: SetJobNoteInput): Promise<SetJobNoteOutput> {
  return saveJobNote(parseInput(setJobNoteInputSchema, input));
}

/**
 * Reads the full job, the user's note and job-only classifiers without triggering matching.
 * Parses input before querying; invalid input rejects with an InvalidInputError.
 * @throws {NotFoundError} When the job is not in the user's job list.
 */
export async function getJob(input: GetJobInput): Promise<GetJobOutput> {
  const { userId, jobId } = parseInput(getJobInputSchema, input);
  const job = await findJob(userId, jobId);
  if (job === undefined) throw new NotFoundError("Job not found");
  return job;
}

/**
 * Lists the user's job list, including hidden/offline jobs, jobs without matches and processing
 * matches; each entry holds the matches of the user's resumes that are not deleted. Orders by
 * posting date descending, then job ID ascending; no pagination. Returns [] for an empty list or
 * unknown user. Does not trigger matching. Parses input before querying; invalid input rejects
 * with an InvalidInputError.
 */
export async function listJobEntries(input: ListJobEntriesInput): Promise<ListJobEntriesOutput> {
  const { userId } = parseInput(listJobEntriesInputSchema, input);
  return findJobEntries(userId);
}

/**
 * The match of one of the user's resumes against a job. Parses input before querying;
 * invalid input rejects with an InvalidInputError.
 * @throws {NotFoundError} When the resume is unavailable to the user or the job was never matched.
 */
export async function getMatch(input: GetMatchInput): Promise<Match> {
  const { userId, resumeId, jobId } = parseInput(getMatchInputSchema, input);
  const match = await findMatch(userId, resumeId, jobId);
  if (match === undefined) throw new NotFoundError("Match not found");
  return match;
}
