import { and, desc, eq, isNull, notExists } from "drizzle-orm";

import { db } from "#packages/db";
import { candidates, candidateJobs, jobs, profiles } from "#packages/db/schema";
import type { CriterionAssessment } from "#packages/matching-core";
import type { StructuredCandidate } from "#packages/structured-candidate";
import type { StructuredJob } from "#packages/structured-job";

import type { Match, JobSummary } from "../schema";

/** A job as structured job extraction sees it. */
export type JobToExtract =
  /** Job removed. */
  | { status: "gone" }
  /** Structured job stored for the current job Markdown. */
  | { status: "structured" }
  /** No structured job for the current job Markdown yet. */
  | { status: "unstructured"; markdown: string };

/** Whether a job still needs its structured job extracted, with the Markdown to extract from. */
export async function readJobToExtract(jobId: string): Promise<JobToExtract> {
  const [row] = await db
    .select({ markdown: jobs.markdown, structured: jobs.structured })
    .from(jobs)
    .where(eq(jobs.id, jobId));
  if (!row) return { status: "gone" };
  return row.structured === null
    ? { status: "unstructured", markdown: row.markdown }
    : { status: "structured" };
}

/**
 * Stores a job's structured job, extracted from `markdown`; does nothing when the job was removed
 * or its Markdown changed meanwhile, since a newer crawl will extract again.
 */
export async function saveStructuredJob(
  jobId: string,
  markdown: string,
  structured: StructuredJob,
): Promise<void> {
  await db
    .update(jobs)
    .set({ structured })
    .where(and(eq(jobs.id, jobId), eq(jobs.markdown, markdown)));
}

/**
 * IDs of the user's candidates that are not deleted and have no candidate job for the job yet,
 * oldest first; processing candidates are included.
 */
export async function listCandidateIdsToMatch(userId: string, jobId: string): Promise<string[]> {
  const rows = await db
    .select({ id: candidates.id })
    .from(candidates)
    .innerJoin(profiles, eq(profiles.id, candidates.profileId))
    .where(
      and(
        eq(profiles.userId, userId),
        isNull(candidates.deletedAt),
        notExists(
          db
            .select()
            .from(candidateJobs)
            .where(
              and(eq(candidateJobs.candidateId, candidates.id), eq(candidateJobs.jobId, jobId)),
            ),
        ),
      ),
    )
    .orderBy(candidates.createdAt, candidates.id);
  return rows.map((row) => row.id);
}

/**
 * Marks the match of an owned, not deleted candidate and an existing job as processing, inserting
 * the candidate job untriaged when missing; existing triage state and criterion assessments are
 * kept. Returns false when the candidate or job is not found.
 */
export async function startMatching(
  userId: string,
  candidateId: string,
  jobId: string,
): Promise<boolean> {
  const [found] = await db
    .select({ candidateId: candidates.id, jobId: jobs.id })
    .from(candidates)
    .innerJoin(profiles, eq(profiles.id, candidates.profileId))
    .innerJoin(jobs, eq(jobs.id, jobId))
    .where(
      and(
        eq(candidates.id, candidateId),
        eq(profiles.userId, userId),
        isNull(candidates.deletedAt),
      ),
    );
  if (!found) return false;
  await db
    .insert(candidateJobs)
    .values({ candidateId, jobId, matchStatus: "processing" })
    .onConflictDoUpdate({
      target: [candidateJobs.candidateId, candidateJobs.jobId],
      set: { matchStatus: "processing" },
    });
  return true;
}

/** What a match needs, once both structured forms exist. */
export type MatchInputs =
  | { status: "ready"; candidate: StructuredCandidate; job: StructuredJob }
  /** Candidate still processing or job not extracted yet. */
  | { status: "waiting" }
  /** Candidate deleted, or candidate, job or candidate job removed. */
  | { status: "gone" };

/** The structured candidate and structured job of a processing match, when both exist. */
export async function readMatchInputs(candidateId: string, jobId: string): Promise<MatchInputs> {
  const [row] = await db
    .select({ candidate: candidates, structuredJob: jobs.structured })
    .from(candidateJobs)
    .innerJoin(candidates, eq(candidates.id, candidateJobs.candidateId))
    .innerJoin(jobs, eq(jobs.id, candidateJobs.jobId))
    .where(and(eq(candidateJobs.candidateId, candidateId), eq(candidateJobs.jobId, jobId)));
  if (!row || row.candidate.deletedAt !== null) return { status: "gone" };
  const { candidate, structuredJob } = row;
  if (candidate.structured === null || structuredJob === null) return { status: "waiting" };
  return {
    status: "ready",
    candidate: {
      metadata: {
        id: candidate.id,
        country: candidate.country ?? undefined,
        employmentTypes: candidate.employmentTypes,
        locationTypes: candidate.locationTypes,
        languages: candidate.languages,
      },
      lines: candidate.structured.lines,
      roles: candidate.structured.roles,
    },
    job: structuredJob,
  };
}

/** Stores a match's criterion assessments and the month they are as of; marks it ready. */
export async function completeMatching(
  candidateId: string,
  jobId: string,
  criterionAssessments: CriterionAssessment[],
  asOf: string,
): Promise<void> {
  await db
    .update(candidateJobs)
    .set({ criterionAssessments, matchedAsOf: asOf, matchStatus: "ready" })
    .where(and(eq(candidateJobs.candidateId, candidateId), eq(candidateJobs.jobId, jobId)));
}

/** Jobs returned by {@link listJobs}. */
const latestJobsLimit = 100;

/** The latest {@link latestJobsLimit} stored jobs, newest posting first. */
export async function listJobs(): Promise<JobSummary[]> {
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
