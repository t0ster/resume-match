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
import { criterionAssessmentSchema } from "#packages/matching-core/schema";
import { structuredJobSchema } from "#packages/structured-job/schema";

import { getJobOutputSchema, type GetJobOutput, type JobListEntry, type Match } from "../schema";

/** Full job and resume-specific facts; inaccessible entries are indistinguishable from missing ones. */
export async function findJob(
  userId: string,
  resumeId: string,
  jobId: string,
): Promise<GetJobOutput | undefined> {
  const [row] = await db
    .select({
      job: jobs,
      note: resumeJobs.note,
      classifiers: resumeJobs.classifierResults,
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
  // Stored JSON is a boundary: corrupt jobs/classifiers are defects, not partial responses.
  return getJobOutputSchema.parse({
    ...row.job,
    datePosted: row.job.datePosted.toISOString(),
    lastFetchedAt: row.job.lastFetchedAt.toISOString(),
    note: row.note,
    classifiers: { ...row.job.classifierResults, ...row.classifiers },
  });
}

/**
 * The job list of the user's resume, newest posting first, then by job ID. Undefined unless the
 * resume and its bucket exist, are not deleted and belong to the user. Labels are limited to the
 * owning profile's labels, oldest added first.
 */
export async function findJobEntries(
  userId: string,
  resumeId: string,
): Promise<JobListEntry[] | undefined> {
  // Repeatable read: entries and labels come from one snapshot.
  const snapshot = await db.transaction(
    async (tx) => {
      const rows = await tx
        .select({
          profileId: profiles.id,
          structuredJob: jobs.structured,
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
            classifierResults: jobs.classifierResults,
          },
          entry: {
            matchStatus: resumeJobs.matchStatus,
            matchedAsOf: resumeJobs.matchedAsOf,
            criterionAssessments: resumeJobs.criterionAssessments,
            classifierResults: resumeJobs.classifierResults,
            seenAt: resumeJobs.seenAt,
            stage: resumeJobs.stage,
            stageChangedAt: resumeJobs.stageChangedAt,
            hiddenAt: resumeJobs.hiddenAt,
            starredAt: resumeJobs.starredAt,
            appliedAt: resumeJobs.appliedAt,
            note: resumeJobs.note,
          },
        })
        .from(resumes)
        .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
        .innerJoin(profiles, eq(profiles.id, resumeBuckets.profileId))
        .leftJoin(resumeJobs, eq(resumeJobs.resumeId, resumes.id))
        .leftJoin(jobs, eq(jobs.id, resumeJobs.jobId))
        .where(
          and(
            eq(resumes.id, resumeId),
            eq(profiles.userId, userId),
            isNull(resumes.deletedAt),
            isNull(resumeBuckets.deletedAt),
          ),
        )
        .orderBy(desc(jobs.datePosted), asc(jobs.id));
      const [first] = rows;
      if (!first) return undefined;

      const labelRows = await tx
        .select({ jobId: resumeJobLabels.jobId, labelId: resumeJobLabels.labelId })
        .from(resumeJobLabels)
        .innerJoin(labels, eq(labels.id, resumeJobLabels.labelId))
        .where(and(eq(resumeJobLabels.resumeId, resumeId), eq(labels.profileId, first.profileId)))
        .orderBy(asc(resumeJobLabels.addedAt), asc(resumeJobLabels.labelId));
      return { rows, labelRows };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  if (!snapshot) return undefined;
  const { rows, labelRows } = snapshot;
  const labelIdsByJob = Map.groupBy(labelRows, (row) => row.jobId);

  return rows.flatMap(({ job, entry, structuredJob }) => {
    // The left join yields one row without a job for an empty job list.
    if (!job || !entry) return [];
    const { classifierResults: jobClassifierResults, ...jobFacts } = job;
    const jobListEntry: JobListEntry = {
      resumeId,
      job: {
        ...jobFacts,
        datePosted: jobFacts.datePosted.toISOString(),
        lastFetchedAt: jobFacts.lastFetchedAt.toISOString(),
      },
      classifiers: {
        ...jobClassifierResults,
        ...entry.classifierResults,
      },
      match: {
        status: entry.matchStatus,
        asOf: entry.matchedAsOf,
        summary: summarizeJobMatch(entry.criterionAssessments, structuredJob),
      },
      seenAt: entry.seenAt?.toISOString() ?? null,
      stage: entry.stage,
      stageChangedAt: entry.stageChangedAt?.toISOString() ?? null,
      hiddenAt: entry.hiddenAt?.toISOString() ?? null,
      starredAt: entry.starredAt?.toISOString() ?? null,
      appliedAt: entry.appliedAt?.toISOString() ?? null,
      note: entry.note,
      labelIds: labelIdsByJob.get(job.id)?.map(({ labelId }) => labelId) ?? [],
    };
    return [jobListEntry];
  });
}

/** Corrupt stored matches are defects: never present partial or ambiguously attributed counts. */
function summarizeJobMatch(
  storedAssessments: unknown,
  storedStructuredJob: unknown,
): JobListEntry["match"]["summary"] {
  if (storedAssessments === null) return null;
  const assessments = criterionAssessmentSchema.array().safeParse(storedAssessments);
  const structuredJob = structuredJobSchema.safeParse(storedStructuredJob);
  if (!assessments.success || !structuredJob.success) {
    throw new Error("Job match summary has invalid stored assessments or structured job");
  }
  const criterions = new Map(
    structuredJob.data.criterions.map((criterion) => [criterion.id, criterion]),
  );
  if (criterions.size !== structuredJob.data.criterions.length) {
    throw new Error("Job match summary has duplicate structured job criterion IDs");
  }
  const summary = {
    required: { met: 0, not_met: 0, unknown: 0 },
    preferred: { met: 0, not_met: 0, unknown: 0 },
  };
  const assessedIds = new Set<string>();
  for (const { criterionId, assessment } of assessments.data) {
    const criterion = criterions.get(criterionId);
    if (!criterion) {
      throw new Error("Job match summary references an unknown criterion ID");
    }
    if (assessedIds.has(criterionId)) {
      throw new Error("Job match summary has duplicate criterion assessments");
    }
    assessedIds.add(criterionId);
    summary[criterion.importance][assessment]++;
  }
  if (assessedIds.size !== criterions.size) {
    throw new Error("Job match summary is missing criterion assessments");
  }
  return summary;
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
