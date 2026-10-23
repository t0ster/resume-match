import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { yearMonthSchema } from "#lib/dates";
import { classifierResultsSchema } from "#packages/classify/schema";
import { db } from "#packages/db";
import { jobs, profiles, resumeBuckets, resumeJobs, resumes } from "#packages/db/schema";
import type { FetchedJob } from "#packages/job-sources";
import { criterionAssessmentSchema } from "#packages/matching-core/schema";
import { structuredJobSchema } from "#packages/structured-job/schema";
import { type StructuredResume, structuredResumeSchema } from "#packages/structured-resume/schema";

import type { JobSummary } from "../schema";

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

/** Snapshot of the user's ready, non-deleted resumes, oldest first; processing resumes are skipped. */
export async function listReadyResumeIds(userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: resumes.id })
    .from(resumes)
    .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
    .innerJoin(profiles, eq(profiles.id, resumeBuckets.profileId))
    .where(
      and(
        eq(profiles.userId, userId),
        eq(resumes.status, "ready"),
        isNull(resumes.deletedAt),
        isNull(resumeBuckets.deletedAt),
      ),
    )
    .orderBy(asc(resumes.createdAt), asc(resumes.id));
  return rows.map(({ id }) => id);
}

/**
 * Inserts a fetched job. A job already stored keeps its description and what was computed from
 * it, so existing matches stay consistent; only its fetch time and online state are refreshed.
 */
export async function saveFetchedJob({ job, sourceMetadata }: FetchedJob): Promise<void> {
  const fetchState = { lastFetchedAt: new Date(job.lastFetchedAt), offline: job.offline };
  await db
    .insert(jobs)
    .values({
      id: job.id,
      title: job.title,
      company: job.company,
      url: job.url,
      datePosted: new Date(job.datePosted),
      markdown: job.markdown,
      salary: job.salary,
      employmentType: job.employmentType,
      locationTypes: job.locationTypes,
      candidateCountries: job.candidateCountries,
      meta: sourceMetadata,
      ...fetchState,
    })
    .onConflictDoUpdate({ target: jobs.id, set: fetchState });
}

/** Preparation is published as one complete result; partial classifier maps are invalid. */
const jobPreparationSchema = z.object({
  structured: structuredJobSchema,
  classifierResults: classifierResultsSchema
    .pick({ "job-professionalism": true, "job-professionalism-extended": true })
    .required(),
});
type JobPreparation = z.infer<typeof jobPreparationSchema>;

/** The stored description and its canonical complete preparation; null means not prepared. */
export async function findJobPreparation(
  jobId: string,
): Promise<{ markdown: string; preparation: JobPreparation | null }> {
  const [row] = await db
    .select({
      markdown: jobs.markdown,
      structured: jobs.structured,
      classifierResults: jobs.classifierResults,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId));
  if (!row) throw new Error(`Job ${jobId} is not stored`);
  return {
    markdown: row.markdown,
    preparation: row.structured === null ? null : jobPreparationSchema.parse(row),
  };
}

/** Publishes a complete preparation once; concurrent losers must read the stored winner. */
export async function saveJobPreparation(
  jobId: string,
  preparation: JobPreparation,
): Promise<void> {
  await db
    .update(jobs)
    .set(preparation)
    .where(and(eq(jobs.id, jobId), isNull(jobs.structured)));
}

/** A ready resume's content; undefined unless ready and not deleted. */
export async function findReadyResume(
  resumeId: string,
): Promise<{ markdown: string; structured: StructuredResume } | undefined> {
  const [row] = await db
    .select({ markdown: resumes.markdown, structured: resumes.structured })
    .from(resumes)
    .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
    .where(
      and(
        eq(resumes.id, resumeId),
        eq(resumes.status, "ready"),
        isNull(resumes.deletedAt),
        isNull(resumeBuckets.deletedAt),
      ),
    );
  if (!row?.markdown || !row.structured) return undefined;
  return { markdown: row.markdown, structured: structuredResumeSchema.parse(row.structured) };
}

/** A match is one immutable result: assessments, their month, and both classifier scores. */
const completedMatchSchema = z.object({
  asOf: yearMonthSchema,
  criterionAssessments: criterionAssessmentSchema.array(),
  classifierResults: classifierResultsSchema
    .pick({ "cv-relevance": true, "seniority-fit": true })
    .required(),
});
type CompletedMatch = z.infer<typeof completedMatchSchema>;

/** The complete stored match, or undefined when the resume has no ready match for this job. */
export async function findStoredMatch(
  resumeId: string,
  jobId: string,
): Promise<CompletedMatch | undefined> {
  const [row] = await db
    .select({
      asOf: resumeJobs.matchedAsOf,
      criterionAssessments: resumeJobs.criterionAssessments,
      classifierResults: resumeJobs.classifierResults,
    })
    .from(resumeJobs)
    .where(
      and(
        eq(resumeJobs.resumeId, resumeId),
        eq(resumeJobs.jobId, jobId),
        eq(resumeJobs.matchStatus, "ready"),
      ),
    );
  return row ? completedMatchSchema.parse(row) : undefined;
}

/**
 * Inserts a complete match once. Conflicts leave the winning match, triage, and labels untouched;
 * imports never create partial or processing matches.
 */
export async function saveMatch(
  resumeId: string,
  jobId: string,
  { asOf, criterionAssessments, classifierResults }: CompletedMatch,
): Promise<void> {
  await db
    .insert(resumeJobs)
    .values({
      resumeId,
      jobId,
      matchStatus: "ready",
      matchedAsOf: asOf,
      criterionAssessments,
      classifierResults,
    })
    .onConflictDoNothing({ target: [resumeJobs.resumeId, resumeJobs.jobId] });
}
