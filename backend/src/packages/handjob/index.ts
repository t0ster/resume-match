/**
 * Handjob: job lists and matches of a user's resumes against jobs, with their evidence.
 * @packageDocumentation
 */
import { NotFoundError } from "#lib/errors";

import { findMatch } from "./lib/store";
import {
  getMatchInputSchema,
  type GetMatchInput,
  type Match,
  type ListJobEntriesInput,
  type ListJobEntriesOutput,
} from "./schema";

/**
 * Contract only; not implemented. Lists all entries for an owned, non-deleted resume in a
 * non-deleted bucket, including hidden/offline jobs and processing matches. Orders by posting
 * date descending, then job ID ascending; no pagination. Returns [] for an empty list;
 * rejects for a missing, deleted or unowned resume/bucket. Does not trigger matching.
 * The implementation will parse input before querying; invalid input will reject with a ZodError.
 *
 * @throws Always rejects with a not-implemented error until the read implementation is added.
 */
export async function listJobEntries(_input: ListJobEntriesInput): Promise<ListJobEntriesOutput> {
  throw new Error("handjob.listJobEntries is not implemented");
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
