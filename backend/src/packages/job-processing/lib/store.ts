import { and, desc, eq, isNull } from "drizzle-orm";

import { db } from "#packages/db";
import { candidates, candidateJobs, jobs, profiles } from "#packages/db/schema";

import type { Match, JobSummary } from "../schema";

/** Jobs returned by {@link listLatestJobs}. */
const latestJobsLimit = 100;

/** The latest {@link latestJobsLimit} stored jobs, newest posting first. */
export async function listLatestJobs(): Promise<JobSummary[]> {
  const rows = await db
    .select({ id: jobs.id, title: jobs.title, company: jobs.company, datePosted: jobs.datePosted })
    .from(jobs)
    .orderBy(desc(jobs.datePosted), jobs.id)
    .limit(latestJobsLimit);
  return rows.map((row) => ({ ...row, datePosted: row.datePosted.toISOString() }));
}

/** A match of the user's candidate that is not deleted; undefined otherwise. */
export async function findMatch(
  userId: string,
  candidateId: string,
  jobId: string,
): Promise<Match | undefined> {
  const [row] = await db
    .select({
      matchStatus: candidateJobs.matchStatus,
      matchedAsOf: candidateJobs.matchedAsOf,
      criterionAssessments: candidateJobs.criterionAssessments,
      structuredJob: jobs.structured,
    })
    .from(candidateJobs)
    .innerJoin(candidates, eq(candidates.id, candidateJobs.candidateId))
    .innerJoin(profiles, eq(profiles.id, candidates.profileId))
    .innerJoin(jobs, eq(jobs.id, candidateJobs.jobId))
    .where(
      and(
        eq(candidateJobs.candidateId, candidateId),
        eq(candidateJobs.jobId, jobId),
        eq(profiles.userId, userId),
        isNull(candidates.deletedAt),
      ),
    );
  if (!row) return undefined;
  return {
    status: row.matchStatus,
    asOf: row.matchedAsOf,
    criterionAssessments: row.criterionAssessments,
    criterions: row.structuredJob?.criterions ?? null,
  };
}
