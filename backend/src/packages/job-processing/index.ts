/**
 * Job processing: stored jobs and matches of users' resumes against them, read from the database.
 *
 * @packageDocumentation
 */
import { findMatch, listLatestJobs as listStoredLatestJobs } from "./lib/store";
import { type Match, type GetMatchInput, getMatchInputSchema, type JobSummary } from "./schema";

export type { Match, GetMatchInput, JobSummary } from "./schema";

/**
 * Temporary, for debugging (the `/dev-handjob` job picker): the 100 latest stored jobs, newest
 * posting first.
 */
export async function listLatestJobs(): Promise<JobSummary[]> {
  return listStoredLatestJobs();
}

/**
 * The match of one of the user's resumes against a job; undefined when the resume or its candidate
 * is absent, deleted or not owned by the user, or the job was never matched. Parses input before
 * querying; invalid input rejects with a ZodError.
 */
export async function getMatch(input: GetMatchInput): Promise<Match | undefined> {
  const { userId, resumeId, jobId } = getMatchInputSchema.parse(input);
  return findMatch(userId, resumeId, jobId);
}
