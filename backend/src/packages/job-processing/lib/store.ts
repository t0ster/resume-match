import { and, desc, eq, isNull } from "drizzle-orm";

import { db } from "#packages/db";
import { candidates, jobs, matches, profiles, resumes } from "#packages/db/schema";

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

/** A match of the user's resume; undefined unless the resume and its candidate are not deleted. */
export async function findMatch(
  userId: string,
  resumeId: string,
  jobId: string,
): Promise<Match | undefined> {
  const [row] = await db
    .select({
      status: matches.status,
      asOf: matches.asOf,
      criterionAssessments: matches.criterionAssessments,
      structuredJob: jobs.structured,
    })
    .from(matches)
    .innerJoin(resumes, eq(resumes.id, matches.resumeId))
    .innerJoin(candidates, eq(candidates.id, matches.candidateId))
    .innerJoin(profiles, eq(profiles.id, candidates.profileId))
    .innerJoin(jobs, eq(jobs.id, matches.jobId))
    .where(
      and(
        eq(matches.resumeId, resumeId),
        eq(matches.jobId, jobId),
        eq(profiles.userId, userId),
        isNull(resumes.deletedAt),
        isNull(candidates.deletedAt),
      ),
    );
  if (!row) return undefined;
  return {
    status: row.status,
    asOf: row.asOf,
    criterionAssessments: row.criterionAssessments,
    criterions: row.structuredJob?.criterions ?? null,
  };
}
