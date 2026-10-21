import { and, desc, eq, isNull } from "drizzle-orm";

import { db } from "#packages/db";
import { jobs, profiles, resumes, resumeVariantJobs, resumeVariants } from "#packages/db/schema";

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

/** A match of the user's resume variant; undefined unless the variant and its resume are not deleted. */
export async function findMatch(
  userId: string,
  variantId: string,
  jobId: string,
): Promise<Match | undefined> {
  const [row] = await db
    .select({
      status: resumeVariantJobs.matchStatus,
      asOf: resumeVariantJobs.matchedAsOf,
      criterionAssessments: resumeVariantJobs.criterionAssessments,
      structuredJob: jobs.structured,
    })
    .from(resumeVariantJobs)
    .innerJoin(resumeVariants, eq(resumeVariants.id, resumeVariantJobs.variantId))
    .innerJoin(resumes, eq(resumes.id, resumeVariants.resumeId))
    .innerJoin(profiles, eq(profiles.id, resumes.profileId))
    .innerJoin(jobs, eq(jobs.id, resumeVariantJobs.jobId))
    .where(
      and(
        eq(resumeVariantJobs.variantId, variantId),
        eq(resumeVariantJobs.jobId, jobId),
        eq(profiles.userId, userId),
        isNull(resumeVariants.deletedAt),
        isNull(resumes.deletedAt),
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
