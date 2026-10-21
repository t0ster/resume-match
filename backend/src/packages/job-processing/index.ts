/**
 * Job processing: stored jobs read from the database.
 *
 * @packageDocumentation
 */
import { listLatestJobs as listStoredLatestJobs } from "./lib/store";
import { type JobSummary } from "./schema";

/**
 * Temporary, for debugging (the `/dev-handjob` job picker): the 100 latest stored jobs, newest
 * posting first.
 */
export async function listLatestJobs(): Promise<JobSummary[]> {
  return listStoredLatestJobs();
}
