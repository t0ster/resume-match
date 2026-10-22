/**
 * Handjob: job lists and matches of a user's resumes against jobs, with their evidence.
 * @packageDocumentation
 */
import { NotFoundError } from "#lib/errors";

import { findMatch, findJobEntries } from "./lib/store";
import {
  getMatchInputSchema,
  listJobEntriesInputSchema,
  type GetMatchInput,
  type Match,
  type ListJobEntriesInput,
  type ListJobEntriesOutput,
} from "./schema";

/**
 * Lists all entries for an owned, non-deleted resume in a
 * non-deleted bucket, including hidden/offline jobs and processing matches. Orders by posting
 * date descending, then job ID ascending; no pagination. Returns [] for an empty list;
 * rejects for a missing, deleted or unowned resume/bucket. Does not trigger matching.
 * Parses input before querying; invalid input rejects with a ZodError.
 *
 * @throws {NotFoundError} When the resume or its bucket is missing, deleted or unowned.
 */
export async function listJobEntries(input: ListJobEntriesInput): Promise<ListJobEntriesOutput> {
  const { userId, resumeId } = listJobEntriesInputSchema.parse(input);
  const entries = await findJobEntries(userId, resumeId);
  if (entries === undefined) throw new NotFoundError("Resume not found");
  return entries;
}

/**
 * The match of one of the user's resumes against a job. Parses input before querying;
 * invalid input rejects with a ZodError.
 * @throws {NotFoundError} When the resume is unavailable to the user or the job was never matched.
 */
export async function getMatch(input: GetMatchInput): Promise<Match> {
  const { userId, resumeId, jobId } = getMatchInputSchema.parse(input);
  const match = await findMatch(userId, resumeId, jobId);
  if (match === undefined) throw new NotFoundError("Match not found");
  return match;
}
