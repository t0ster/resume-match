import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { yearMonthSchema } from "#lib/dates";
import { classifierResultsSchema } from "#packages/classify/schema";
import { db } from "#packages/db";
import { jobs, profiles, resumeBuckets, resumeJobs, resumes } from "#packages/db/schema";
import type { FetchedJob } from "#packages/job-sources";
import { criterionAssessmentSchema } from "#packages/matching-core/schema";
import { type StructuredJob, structuredJobSchema } from "#packages/structured-job/schema";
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

/** Job classifier results stored on a job; each is its own result and absent until computed. */
const jobClassifierResultsSchema = classifierResultsSchema.pick({
  "job-professionalism": true,
  "job-professionalism-extended": true,
});

/** A job's preparation results so far; each is complete or absent. */
const jobPreparationSchema = z.object({
  structured: structuredJobSchema.nullable(),
  classifierResults: jobClassifierResultsSchema,
});
type JobPreparation = z.infer<typeof jobPreparationSchema>;

/** A stored job's Job Markdown and its preparation results so far; throws when the job is absent. */
export async function findJobPreparation(
  jobId: string,
): Promise<JobPreparation & { markdown: string }> {
  const [row] = await db
    .select({
      markdown: jobs.markdown,
      structured: jobs.structured,
      classifierResults: jobs.classifierResults,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId));
  if (!row) throw new Error(`Job ${jobId} is not stored`);
  const preparation = jobPreparationSchema.parse({
    structured: row.structured,
    classifierResults: row.classifierResults ?? {},
  });
  return { markdown: row.markdown, ...preparation };
}

/**
 * Stores preparation results that are still absent, atomically: a stored structured job and
 * stored classifier results win over these, so concurrent losers must read the stored winners.
 */
export async function saveJobPreparation(
  jobId: string,
  {
    structured,
    classifierResults,
  }: { structured?: StructuredJob } & Pick<JobPreparation, "classifierResults">,
): Promise<void> {
  await db
    .update(jobs)
    .set({
      ...(structured && {
        structured: sql`coalesce(${jobs.structured}, ${JSON.stringify(structured)}::jsonb)`,
      }),
      classifierResults: sql`${JSON.stringify(classifierResults)}::jsonb || coalesce(${jobs.classifierResults}, '{}'::jsonb)`,
    })
    .where(eq(jobs.id, jobId));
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

/** A match: criterion assessments with the month they are as of; stored whole or absent. */
const matchSchema = z.object({
  asOf: yearMonthSchema,
  criterionAssessments: criterionAssessmentSchema.array(),
});
type Match = z.infer<typeof matchSchema>;

/** Match classifier results; each is its own result and absent until computed. */
const matchClassifierResultsSchema = classifierResultsSchema.pick({
  "cv-relevance": true,
  "seniority-fit": true,
});
type MatchClassifierResults = z.infer<typeof matchClassifierResultsSchema>;

/** A resume's computed results for one job: its match and match classifier results. */
interface ResumeJobResults {
  match?: Match;
  classifierResults: MatchClassifierResults;
}

/** The resume's stored results for the job; undefined when the job is not in its job list. */
export async function findResumeJobResults(
  resumeId: string,
  jobId: string,
): Promise<ResumeJobResults | undefined> {
  const [row] = await db
    .select({
      asOf: resumeJobs.matchedAsOf,
      criterionAssessments: resumeJobs.criterionAssessments,
      classifierResults: resumeJobs.classifierResults,
    })
    .from(resumeJobs)
    .where(and(eq(resumeJobs.resumeId, resumeId), eq(resumeJobs.jobId, jobId)));
  if (!row) return undefined;
  const { asOf, criterionAssessments, classifierResults } = row;
  return {
    ...(criterionAssessments !== null && {
      match: matchSchema.parse({ asOf, criterionAssessments }),
    }),
    classifierResults: matchClassifierResultsSchema.parse(classifierResults ?? {}),
  };
}

/**
 * Adds the job to the resume's job list and stores results atomically; triage and labels are never
 * touched. Stores the match only if none is stored, so the first stored match wins; adds missing
 * classifier results, keeping stored ones. Without a match the entry is processing.
 */
export async function saveResumeJobResults(
  resumeId: string,
  jobId: string,
  { match, classifierResults }: ResumeJobResults,
): Promise<void> {
  const storeMatch = sql`${resumeJobs.criterionAssessments} is null`;
  await db
    .insert(resumeJobs)
    .values({
      resumeId,
      jobId,
      matchStatus: match ? "ready" : "processing",
      matchedAsOf: match?.asOf ?? null,
      criterionAssessments: match?.criterionAssessments ?? null,
      classifierResults,
    })
    .onConflictDoUpdate({
      target: [resumeJobs.resumeId, resumeJobs.jobId],
      set: {
        matchStatus: sql`case when ${storeMatch} then excluded.match_status else ${resumeJobs.matchStatus} end`,
        matchedAsOf: sql`case when ${storeMatch} then excluded.matched_as_of else ${resumeJobs.matchedAsOf} end`,
        criterionAssessments: sql`case when ${storeMatch} then excluded.criterion_assessments else ${resumeJobs.criterionAssessments} end`,
        classifierResults: sql`coalesce(excluded.classifier_results, '{}'::jsonb) || coalesce(${resumeJobs.classifierResults}, '{}'::jsonb)`,
      },
    });
}
