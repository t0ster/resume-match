/**
 * Handjob: job lists and matches of a user's resumes against jobs, with their evidence.
 * @packageDocumentation
 */
import { NotFoundError, parseInput } from "#lib/errors";

import {
  saveJobSeen,
  saveJobStage,
  saveJobStarred,
  saveJobHidden,
  saveJobNote,
} from "./lib/job-actions";
import { findJob, findJobEntries, findMatch } from "./lib/store";
import {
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

/**
 * Marks jobs of an owned resume seen or unseen atomically; repeats retain existing seen times.
 * Invalid input rejects with InvalidInputError; inaccessible entries reject with NotFoundError.
 */
export async function setJobSeen(input: SetJobSeenInput): Promise<SetJobSeenOutput> {
  return saveJobSeen(parseInput(setJobSeenInputSchema, input));
}

/**
 * Sets jobs' stage atomically, marking transitions seen and recording their time.
 * Invalid input rejects with InvalidInputError; inaccessible entries reject with NotFoundError.
 */
export async function setJobStage(input: SetJobStageInput): Promise<SetJobStageOutput> {
  return saveJobStage(parseInput(setJobStageInputSchema, input));
}

/**
 * Stars or unstars jobs of an owned resume atomically, without marking them seen.
 * Invalid input rejects with InvalidInputError; inaccessible entries reject with NotFoundError.
 */
export async function setJobStarred(input: SetJobStarredInput): Promise<SetJobStarredOutput> {
  return saveJobStarred(parseInput(setJobStarredInputSchema, input));
}

/**
 * Hides or restores jobs of an owned resume atomically; both actions mark them seen.
 * Invalid input rejects with InvalidInputError; inaccessible entries reject with NotFoundError.
 */
export async function setJobHidden(input: SetJobHiddenInput): Promise<SetJobHiddenOutput> {
  return saveJobHidden(parseInput(setJobHiddenInputSchema, input));
}

/**
 * Saves one owned resume–job note without marking seen; blank text clears the note.
 * Invalid input rejects with InvalidInputError; an inaccessible entry rejects with NotFoundError.
 */
export async function setJobNote(input: SetJobNoteInput): Promise<SetJobNoteOutput> {
  return saveJobNote(parseInput(setJobNoteInputSchema, input));
}

/**
 * Reads the full job, resume–job note and available classifiers without triggering matching.
 * Parses input before querying; invalid input rejects with an InvalidInputError.
 * @throws {NotFoundError} When the entry is absent, or its resume/bucket is deleted or not owned.
 */
export async function getJob(input: GetJobInput): Promise<GetJobOutput> {
  const { userId, resumeId, jobId } = parseInput(getJobInputSchema, input);
  const job = await findJob(userId, resumeId, jobId);
  if (job === undefined) throw new NotFoundError("Job not found");
  return job;
}

/**
 * Lists all entries for an owned, non-deleted resume in a non-deleted bucket, including
 * hidden/offline jobs and processing matches. Orders by posting date descending, then job ID
 * ascending; no pagination. Returns [] for an empty list. Does not trigger matching.
 * Parses input before querying; invalid input rejects with an InvalidInputError.
 *
 * @throws {NotFoundError} When the resume or its bucket is missing, deleted or not the user's.
 */
export async function listJobEntries(input: ListJobEntriesInput): Promise<ListJobEntriesOutput> {
  const { userId, resumeId } = parseInput(listJobEntriesInputSchema, input);
  const entries = await findJobEntries(userId, resumeId);
  if (entries === undefined) throw new NotFoundError("Resume not found");
  return entries;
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
