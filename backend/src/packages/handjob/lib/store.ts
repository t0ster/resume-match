import { and, eq, isNull } from "drizzle-orm";

import { db } from "#packages/db";
import { jobs, profiles, resumeBuckets, resumeJobs, resumes } from "#packages/db/schema";

import type { Match } from "../schema";

/** A match of the user's resume; undefined unless the resume and its bucket are not deleted. */
export async function findMatch(
  userId: string,
  resumeId: string,
  jobId: string,
): Promise<Match | undefined> {
  const [row] = await db
    .select({
      status: resumeJobs.matchStatus,
      asOf: resumeJobs.matchedAsOf,
      criterionAssessments: resumeJobs.criterionAssessments,
      structuredJob: jobs.structured,
      structuredResume: resumes.structured,
    })
    .from(resumeJobs)
    .innerJoin(resumes, eq(resumes.id, resumeJobs.resumeId))
    .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
    .innerJoin(profiles, eq(profiles.id, resumeBuckets.profileId))
    .innerJoin(jobs, eq(jobs.id, resumeJobs.jobId))
    .where(
      and(
        eq(resumeJobs.resumeId, resumeId),
        eq(resumeJobs.jobId, jobId),
        eq(profiles.userId, userId),
        isNull(resumes.deletedAt),
        isNull(resumeBuckets.deletedAt),
      ),
    );
  if (!row) return undefined;
  const citedResumeLines = new Set(
    row.criterionAssessments?.flatMap((assessment) => assessment.resumeEvidenceIds),
  );
  return {
    status: row.status,
    asOf: row.asOf,
    criterionAssessments: row.criterionAssessments,
    criterions: row.structuredJob
      ? Object.fromEntries(
          row.structuredJob.criterions.map(({ id, ...criterion }) => [id, criterion]),
        )
      : null,
    jobEvidence: row.structuredJob?.evidence ?? {},
    resumeEvidence: Object.fromEntries(
      (row.structuredResume?.lines ?? [])
        .filter((line) => citedResumeLines.has(line.id))
        .map(({ id, text }) => [id, { text }]),
    ),
  };
}
