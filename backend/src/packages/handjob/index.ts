/**
 * Handjob: reads matches of a user's resumes against jobs, with their evidence.
 * @packageDocumentation
 */
import { findMatch } from "./lib/store";
import { getMatchInputSchema, type GetMatchInput, type Match } from "./schema";

/**
 * The match of one of the user's resumes against a job; undefined when the resume is
 * unavailable to the user or the job was never matched. Parses input before
 * querying; invalid input rejects with a ZodError.
 */
export async function getMatch(input: GetMatchInput): Promise<Match | undefined> {
  const { userId, resumeId, jobId } = getMatchInputSchema.parse(input);
  return findMatch(userId, resumeId, jobId);
}
