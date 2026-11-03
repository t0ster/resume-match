/**
 * Reads of the user's job list composed from their owners: entries, triage, labels and matches
 * from job-search's store, resumes from Profile, and job facts from JobCatalog, batched by ID.
 */
import { DateTime, Effect, Order } from "effect";

import type { UserId } from "#lib/auth";
import { JobCatalog } from "#packages/job-catalog/service";
import type { Assessment } from "#packages/matching-core/schema";
import { originalVersionId, type ResumeId } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import type { JobCriterion, JobId } from "#packages/structured-job/schema";

import {
  type GetJobOutput,
  type JobListEntry,
  type JobListMatch,
  JobNotInJobList,
  type Match,
  MatchNotFound,
} from "../schema";
import { JobSearchStore } from "./store";

/**
 * Inconsistent stored matches are defects: never present partial or ambiguously attributed counts.
 * Untraced: runs once per match row, so a span each would flood traces.
 */
const summarizeJobMatch = Effect.fnUntraced(function* (
  assessments: readonly { criterionId: string; assessment: Assessment }[] | null,
  structuredJob: {
    criterions: readonly { id: string; importance: JobCriterion["importance"] }[];
  } | null,
): Effect.fn.Return<JobListMatch["summary"]> {
  if (assessments === null) return null;
  if (structuredJob === null) {
    return yield* Effect.die(new Error("Job match summary has assessments but no structured job"));
  }
  const criterions = new Map(
    structuredJob.criterions.map((criterion) => [criterion.id, criterion]),
  );
  if (criterions.size !== structuredJob.criterions.length) {
    return yield* Effect.die(
      new Error("Job match summary has duplicate structured job criterion IDs"),
    );
  }
  const summary = {
    required: { met: 0, not_met: 0, unknown: 0 },
    preferred: { met: 0, not_met: 0, unknown: 0 },
  };
  const assessedIds = new Set<string>();
  for (const { criterionId, assessment } of assessments) {
    const criterion = criterions.get(criterionId);
    if (!criterion) {
      return yield* Effect.die(new Error("Job match summary references an unknown criterion ID"));
    }
    if (assessedIds.has(criterionId)) {
      return yield* Effect.die(new Error("Job match summary has duplicate criterion assessments"));
    }
    assessedIds.add(criterionId);
    summary[criterion.importance][assessment]++;
  }
  if (assessedIds.size !== criterions.size) {
    return yield* Effect.die(new Error("Job match summary is missing criterion assessments"));
  }
  return summary;
});
/**
 * The user's job list, newest posting first, then by job ID; empty for unknown users. Each entry
 * holds the matches of the user's resumes that are not deleted, oldest resume first.
 */
export const findJobEntries = Effect.fn("findJobEntries")(function* (userId: UserId) {
  const profile = yield* Profile.Service;
  const profileId = yield* profile.findProfileId(userId);
  if (!profileId) return [];
  const store = yield* JobSearchStore.Service;
  const { entries, labelIds } = yield* store.findJobList(profileId);
  const resumes = yield* profile.listResumes({ userId });
  const versions = resumes
    .filter(({ status }) => status === "ready")
    .map(({ id }) => ({ resumeId: id, resumeVersionId: originalVersionId(id) }));
  // Matches after Profile, only for resumes it reported ready: a match exists only once its resume
  // is ready, so one for a resume seen as processing is omitted until the next read.
  const matches = yield* store.findMatches(
    versions.map(({ resumeVersionId }) => resumeVersionId),
    entries.map(({ jobId }) => jobId),
  );
  const jobs = new Map(
    (yield* (yield* JobCatalog.Service).getJobs(entries.map(({ jobId }) => jobId))).map((job) => [
      job.id,
      job,
    ]),
  );
  const matchesByJob = Map.groupBy(matches, (match) => match.jobId);
  const listed = yield* Effect.forEach(entries, ({ jobId, ...triage }) =>
    Effect.gen(function* (): Effect.fn.Return<JobListEntry> {
      const job = jobs.get(jobId);
      if (!job) return yield* Effect.die(new Error(`Job list entry ${jobId} has no stored job`));
      const { classifierResults, structured, ...jobFacts } = job;
      const jobMatches = matchesByJob.get(jobId) ?? [];
      return {
        job: jobFacts,
        jobClassifiers: classifierResults,
        ...triage,
        labelIds: labelIds.get(jobId) ?? [],
        // Oldest resume first, as Profile lists them.
        matches: yield* Effect.forEach(
          versions.flatMap(({ resumeId, resumeVersionId }) =>
            jobMatches
              .filter((match) => match.resumeVersionId === resumeVersionId)
              .map((match) => ({ resumeId, match })),
          ),
          ({ resumeId, match }) =>
            Effect.gen(function* (): Effect.fn.Return<JobListMatch> {
              return {
                resumeId,
                status: match.status,
                asOf: match.asOf,
                summary: yield* summarizeJobMatch(match.criterionAssessments, structured),
                classifiers: match.classifiers,
              };
            }),
        ),
      };
    }),
  );
  return listed.toSorted(
    Order.combine(
      Order.mapInput(Order.flip(DateTime.Order), (entry: JobListEntry) => entry.job.datePosted),
      Order.mapInput(Order.String, (entry: JobListEntry) => entry.job.id),
    ),
  );
});

/** One job of the user's job list with the user's note and job classifiers. */
export const findJob = Effect.fn("findJob")(function* (
  userId: UserId,
  jobId: JobId,
): Effect.fn.Return<
  GetJobOutput,
  JobNotInJobList,
  Profile.Service | JobSearchStore.Service | JobCatalog.Service
> {
  const profileId = yield* (yield* Profile.Service).findProfileId(userId);
  if (!profileId) return yield* new JobNotInJobList();
  const entry = yield* (yield* JobSearchStore.Service).findJobEntry(profileId, jobId);
  if (!entry) return yield* new JobNotInJobList();
  const catalog = yield* JobCatalog.Service;
  const [job] = yield* catalog.getJobs([jobId]);
  if (!job) return yield* Effect.die(new Error(`Job list entry ${jobId} has no stored job`));
  const { markdown } = yield* catalog.findJobPreparation(jobId);
  const { classifierResults, ...facts } = job;
  return { ...facts, markdown, note: entry.note, jobClassifiers: classifierResults };
});

/** A match of one of the user's resumes that is not deleted, for a job in the user's job list. */
export const findMatch = Effect.fn("findMatch")(function* (
  userId: UserId,
  resumeId: ResumeId,
  jobId: JobId,
): Effect.fn.Return<
  Match,
  MatchNotFound,
  Profile.Service | JobSearchStore.Service | JobCatalog.Service
> {
  const profile = yield* Profile.Service;
  const profileId = yield* profile.findProfileId(userId);
  if (!profileId) return yield* new MatchNotFound({ resumeId, jobId });
  // Own rows before Profile and JobCatalog, as in findJobEntries: a stored match's resume is ready
  // or later deleted, never processing.
  const match = yield* (yield* JobSearchStore.Service).findListedMatch(
    profileId,
    originalVersionId(resumeId),
    jobId,
  );
  if (!match) return yield* new MatchNotFound({ resumeId, jobId });
  const resume = yield* profile
    .getResume({ userId, resumeId })
    .pipe(Effect.catchTag("ResumeNotFound", () => Effect.succeed(undefined)));
  if (!resume) return yield* new MatchNotFound({ resumeId, jobId });
  const [job] = yield* (yield* JobCatalog.Service).getJobs([jobId]);
  const structuredJob = job?.structured ?? null;
  const structuredResume = resume.status === "ready" ? resume.structured : null;
  const { criterionAssessments } = match;
  const citedResumeLines = new Set(
    criterionAssessments?.flatMap((assessment) => assessment.resumeEvidenceIds),
  );
  return {
    status: match.status,
    asOf: match.asOf,
    criterionAssessments,
    criterions: structuredJob
      ? Object.fromEntries(structuredJob.criterions.map(({ id, ...criterion }) => [id, criterion]))
      : null,
    jobEvidence: structuredJob?.evidence ?? {},
    resumeEvidence: Object.fromEntries(
      (structuredResume?.lines ?? [])
        .filter((line) => citedResumeLines.has(line.id))
        .map(({ id, text }) => [id, { text }]),
    ),
  };
});
