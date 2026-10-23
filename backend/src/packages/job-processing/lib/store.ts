import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";

import { type ClassifierResults, classifierResultsSchema } from "#packages/classify/schema";
import { db } from "#packages/db";
import { jobs, profiles, resumeBuckets, resumeJobs, resumes } from "#packages/db/schema";
import type { FetchedJob } from "#packages/job-sources";
import {
  type CriterionAssessment,
  criterionAssessmentSchema,
} from "#packages/matching-core/schema";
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

/** IDs of the user's resumes that are not deleted, processing or ready, oldest first. */
export async function listActiveResumeIds(userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: resumes.id })
    .from(resumes)
    .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
    .innerJoin(profiles, eq(profiles.id, resumeBuckets.profileId))
    .where(
      and(eq(profiles.userId, userId), isNull(resumes.deletedAt), isNull(resumeBuckets.deletedAt)),
    )
    .orderBy(asc(resumes.createdAt), asc(resumes.id));
  return rows.map(({ id }) => id);
}

/** Whether a resume can be matched now, must be waited for, or was deleted since snapshotting. */
export type ResumeReadiness = "ready" | "processing" | "deleted";

/** Readiness by resume ID; absent resumes and resumes in deleted buckets are deleted. */
export async function findResumeReadiness(
  resumeIds: string[],
): Promise<Record<string, ResumeReadiness>> {
  const rows = await db
    .select({ id: resumes.id, status: resumes.status })
    .from(resumes)
    .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
    .where(
      and(
        inArray(resumes.id, resumeIds),
        isNull(resumes.deletedAt),
        isNull(resumeBuckets.deletedAt),
      ),
    );
  const statuses = new Map(rows.map((row) => [row.id, row.status]));
  return Object.fromEntries(resumeIds.map((id) => [id, statuses.get(id) ?? "deleted"]));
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

/** A stored job's description and what has been computed from it. */
export interface JobPreparation {
  markdown: string;
  structured: StructuredJob | null;
  /** Job-only classifier results; absent keys are not computed yet. */
  classifierResults: ClassifierResults;
}

/** A stored job's preparation state; throws when the job is absent. */
export async function findJobPreparation(jobId: string): Promise<JobPreparation> {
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
    structured: row.structured && structuredJobSchema.parse(row.structured),
    classifierResults: classifierResultsSchema.parse(row.classifierResults ?? {}),
  };
}

/** Atomically fills missing preparation results; existing structure and classifier keys win. */
export async function saveJobPreparation(
  jobId: string,
  { structured, classifierResults }: Omit<JobPreparation, "markdown">,
): Promise<void> {
  await db
    .update(jobs)
    .set({
      structured: sql`coalesce(${jobs.structured}, ${structured === null ? null : JSON.stringify(structured)}::jsonb)`,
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

/** What a resume's match against a job already holds; undefined when the job is not listed. */
export async function findStoredMatch(
  resumeId: string,
  jobId: string,
): Promise<Partial<CompletedMatch> | undefined> {
  const [row] = await db
    .select({
      status: resumeJobs.matchStatus,
      asOf: resumeJobs.matchedAsOf,
      criterionAssessments: resumeJobs.criterionAssessments,
      classifierResults: resumeJobs.classifierResults,
    })
    .from(resumeJobs)
    .where(and(eq(resumeJobs.resumeId, resumeId), eq(resumeJobs.jobId, jobId)));
  if (!row) return undefined;
  const classifierResults: MatchClassifierResults = classifierResultsSchema.parse(
    row.classifierResults ?? {},
  );
  return row.status === "ready" && row.asOf && row.criterionAssessments
    ? {
        asOf: row.asOf,
        criterionAssessments: criterionAssessmentSchema.array().parse(row.criterionAssessments),
        classifierResults,
      }
    : { classifierResults };
}

/** Resume–job classifier results stored with a match. */
export type MatchClassifierResults = Pick<ClassifierResults, MatchClassifierId>;

/** Classifiers run for every resume–job match. */
export const matchClassifierIds = ["cv-relevance", "seniority-fit"] as const;

/** A resume–job classifier. */
export type MatchClassifierId = (typeof matchClassifierIds)[number];

/** A completed match of a resume against a job. */
export interface CompletedMatch {
  /** Month the assessments are as of, "YYYY-MM". */
  asOf: string;
  criterionAssessments: CriterionAssessment[];
  /** Resume–job classifier results. */
  classifierResults: MatchClassifierResults;
}

/**
 * Adds the job to the resume's job list, or updates its match; triage is kept. Without criterion
 * assessments a new entry stays processing. Concurrent writes preserve completed assessments,
 * their month, ready status, and existing classifier keys.
 */
export async function saveMatch(
  resumeId: string,
  jobId: string,
  { asOf, criterionAssessments, classifierResults }: Partial<CompletedMatch>,
): Promise<void> {
  const match = {
    ...(asOf && criterionAssessments
      ? { matchStatus: "ready" as const, matchedAsOf: asOf, criterionAssessments }
      : { matchStatus: "processing" as const }),
    classifierResults,
  };
  await db
    .insert(resumeJobs)
    .values({ resumeId, jobId, ...match })
    .onConflictDoUpdate({
      target: [resumeJobs.resumeId, resumeJobs.jobId],
      set: {
        matchStatus: sql`case when ${resumeJobs.matchStatus} = 'ready' then ${resumeJobs.matchStatus} else excluded.match_status end`,
        matchedAsOf: sql`case when ${resumeJobs.criterionAssessments} is not null then ${resumeJobs.matchedAsOf} else excluded.matched_as_of end`,
        criterionAssessments: sql`coalesce(${resumeJobs.criterionAssessments}, excluded.criterion_assessments)`,
        classifierResults: sql`coalesce(excluded.classifier_results, '{}'::jsonb) || coalesce(${resumeJobs.classifierResults}, '{}'::jsonb)`,
      },
    });
}
