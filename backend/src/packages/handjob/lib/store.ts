import { and, asc, desc, eq, isNull } from "drizzle-orm";

import { db } from "#packages/db";
import {
  jobs,
  labels,
  profiles,
  resumeBuckets,
  resumeJobLabels,
  resumeJobs,
  resumes,
} from "#packages/db/schema";

import { listJobEntriesOutputSchema, type JobListEntry, type Match } from "../schema";

/** One ownership-scoped snapshot, including empty lists; unavailable resumes return undefined. */
export async function findJobEntries(
  userId: string,
  resumeId: string,
): Promise<JobListEntry[] | undefined> {
  const rows = await db
    .select({
      job: {
        id: jobs.id,
        title: jobs.title,
        company: jobs.company,
        url: jobs.url,
        datePosted: jobs.datePosted,
        lastFetchedAt: jobs.lastFetchedAt,
        offline: jobs.offline,
        salary: jobs.salary,
        employmentType: jobs.employmentType,
        locationTypes: jobs.locationTypes,
        candidateCountries: jobs.candidateCountries,
      },
      entry: {
        status: resumeJobs.matchStatus,
        asOf: resumeJobs.matchedAsOf,
        assessments: resumeJobs.criterionAssessments,
        classifiers: resumeJobs.classifierResults,
        seenAt: resumeJobs.seenAt,
        stage: resumeJobs.stage,
        stageChangedAt: resumeJobs.stageChangedAt,
        hiddenAt: resumeJobs.hiddenAt,
        starredAt: resumeJobs.starredAt,
        appliedAt: resumeJobs.appliedAt,
        note: resumeJobs.note,
      },
      jobClassifiers: jobs.classifierResults,
      labelId: labels.id,
    })
    .from(resumes)
    .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
    .innerJoin(profiles, eq(profiles.id, resumeBuckets.profileId))
    .leftJoin(resumeJobs, eq(resumeJobs.resumeId, resumes.id))
    .leftJoin(jobs, eq(jobs.id, resumeJobs.jobId))
    .leftJoin(
      resumeJobLabels,
      and(
        eq(resumeJobLabels.resumeId, resumeJobs.resumeId),
        eq(resumeJobLabels.jobId, resumeJobs.jobId),
      ),
    )
    .leftJoin(
      labels,
      and(eq(labels.id, resumeJobLabels.labelId), eq(labels.profileId, profiles.id)),
    )
    .where(
      and(
        eq(resumes.id, resumeId),
        eq(profiles.userId, userId),
        isNull(resumes.deletedAt),
        isNull(resumeBuckets.deletedAt),
      ),
    )
    .orderBy(desc(jobs.datePosted), asc(jobs.id), asc(labels.id));
  if (rows.length === 0) return undefined;

  const entries: unknown[] = [];
  const labelIdsByJob = new Map<string, string[]>();
  for (const { job, entry, jobClassifiers, labelId } of rows) {
    if (!job || !entry) continue;
    const existingLabels = labelIdsByJob.get(job.id);
    if (existingLabels) {
      if (labelId) existingLabels.push(labelId);
      continue;
    }
    const labelIds = labelId ? [labelId] : [];
    labelIdsByJob.set(job.id, labelIds);
    const summary = entry.assessments === null ? null : { met: 0, notMet: 0, unknown: 0 };
    for (const assessment of entry.assessments ?? []) {
      if (!summary) break;
      switch (assessment.assessment) {
        case "met":
          summary.met++;
          break;
        case "not_met":
          summary.notMet++;
          break;
        case "unknown":
          summary.unknown++;
          break;
        default:
          throw new Error("Invalid stored criterion assessment");
      }
    }
    entries.push({
      resumeId,
      job: {
        ...job,
        datePosted: job.datePosted.toISOString(),
        lastFetchedAt: job.lastFetchedAt.toISOString(),
      },
      classifiers: Object.fromEntries(
        Object.entries({
          professionalism: jobClassifiers?.professionalism,
          "professionalism-aspects": jobClassifiers?.["professionalism-aspects"],
          "cv-relevance": entry.classifiers?.["cv-relevance"],
          "seniority-fit": entry.classifiers?.["seniority-fit"],
        }).filter(([, result]) => result !== undefined),
      ),
      match: { status: entry.status, asOf: entry.asOf, summary },
      seenAt: entry.seenAt?.toISOString() ?? null,
      stage: entry.stage,
      stageChangedAt: entry.stageChangedAt?.toISOString() ?? null,
      hiddenAt: entry.hiddenAt?.toISOString() ?? null,
      starredAt: entry.starredAt?.toISOString() ?? null,
      appliedAt: entry.appliedAt?.toISOString() ?? null,
      note: entry.note,
      labelIds,
    });
  }
  const parsed = listJobEntriesOutputSchema.safeParse(entries);
  // Stored-data defects are server errors, not caller input errors (HTTP 400).
  if (!parsed.success) throw new Error("Invalid stored job list", { cause: parsed.error });
  return parsed.data;
}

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
