/**
 * Reads of the user's job list composed from their owners: entries, triage, labels and copies of
 * postings, job classifiers and matches from job-list's store, resume versions from Profile, job
 * postings with their Markdown from Postings, structured jobs and match details from Pipeline.
 */
import { Effect } from "effect";

import type { UserId } from "#lib/auth";
import { Pipeline } from "#packages/pipeline/service";
import { Postings } from "#packages/postings/service";
import {
  originalVersionId,
  type ProfileId,
  type ResumeId,
  type ResumeVersionId,
} from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import type { JobId } from "#packages/structured-job/schema";

import {
  type EntryMatch,
  type InvalidCursor,
  type JobEntryDetail,
  JobNotInJobList,
  type ListJobEntriesInput,
  type ListJobEntriesOutput,
  MatchNotFound,
  type ResumeMatch,
} from "../schema";
import { JobListStore, type StoredMatchSummary } from "./store";

/**
 * The profile's resumes whose original version has ready text and a ready analysis, oldest
 * resume first, with that version: the resumes the job list shows matches of.
 */
const listAnalyzedResumeVersions = Effect.fnUntraced(function* (profileId: ProfileId) {
  const versions = (yield* (yield* Profile.Service).listResumeVersions(profileId)).filter(
    ({ textStatus }) => textStatus === "ready",
  );
  const analyses = yield* (yield* Pipeline.Service).listResumeAnalyses(
    versions.map(({ resumeVersionId }) => resumeVersionId),
  );
  const ready = new Set<string>(
    analyses
      .filter(({ status }) => status === "ready")
      .map(({ resumeVersionId }) => resumeVersionId),
  );
  return versions.filter(({ resumeVersionId }) => ready.has(resumeVersionId));
});

/**
 * One page of the user's job list; empty for unknown users. Each entry holds the matches of the
 * user's ready resumes, oldest resume first.
 */
export const findJobEntries = Effect.fn("findJobEntries")(function* ({
  userId,
  resumeId,
  ...page
}: ListJobEntriesInput): Effect.fn.Return<
  ListJobEntriesOutput,
  InvalidCursor,
  Profile.Service | JobListStore.Service | Pipeline.Service
> {
  const profile = yield* Profile.Service;
  const profileId = yield* profile.getProfileId(userId);
  if (!profileId)
    return {
      items: [],
      next: null,
      total: page.cursor === undefined ? 0 : null,
      counts: page.counts
        ? {
            folders: [],
            all: 0,
            resumes: [],
            trashAll: 0,
            processing: 0,
            pending: 0,
          }
        : null,
    };
  // Matches after the resume reads, only for resumes seen analyzed: a match exists only once its
  // resume is analyzed, so one for a resume seen as processing is omitted until the next read.
  const versions = yield* listAnalyzedResumeVersions(profileId);
  const result = yield* (yield* JobListStore.Service).findJobListPage(profileId, {
    ...page,
    resumeId,
    readyVersionIds: versions.map(({ resumeVersionId }) => resumeVersionId),
    scope:
      resumeId === undefined
        ? undefined
        : versions
            .filter((version) => version.resumeId === resumeId)
            .map(({ resumeVersionId }) => resumeVersionId),
  });
  return {
    items: result.items.map((item) => ({
      ...item,
      matches: toEntryMatches(versions, item.matches),
    })),
    next: result.next,
    total: result.total,
    counts: result.counts && {
      ...result.counts,
      resumes: result.counts.resumes.flatMap(({ resumeVersionId, total }) => {
        const version = versions.find((item) => item.resumeVersionId === resumeVersionId);
        return version ? [{ resumeId: version.resumeId, total }] : [];
      }),
    },
  };
});

/** The job's matches as the job list shows them: one per ready resume with one, oldest resume first. */
function toEntryMatches(
  versions: ReadonlyArray<{
    resumeId: ResumeId;
    resumeVersionId: ResumeVersionId;
  }>,
  matches: ReadonlyArray<StoredMatchSummary>,
): Array<EntryMatch> {
  return versions.flatMap(({ resumeId, resumeVersionId }) =>
    matches
      .filter((match) => match.resumeVersionId === resumeVersionId)
      .map(({ assessmentStatus, asOf, summary, classifiers }) => ({
        resumeId,
        assessmentStatus,
        asOf,
        summary,
        classifiers,
      })),
  );
}

/** One job of the user's job list with the user's triage, labels and ready resumes' matches. */
export const findJob = Effect.fn("findJob")(function* (
  userId: UserId,
  jobId: JobId,
): Effect.fn.Return<
  JobEntryDetail,
  JobNotInJobList,
  Profile.Service | JobListStore.Service | Postings.Service | Pipeline.Service
> {
  const profile = yield* Profile.Service;
  const profileId = yield* profile.getProfileId(userId);
  if (!profileId) return yield* new JobNotInJobList();
  const store = yield* JobListStore.Service;
  const entry = yield* store.findJobEntry(profileId, jobId);
  if (!entry) return yield* new JobNotInJobList();
  const versions = yield* listAnalyzedResumeVersions(profileId);
  const matches = yield* store.findMatches(
    versions.map(({ resumeVersionId }) => resumeVersionId),
    [jobId],
  );
  const { posting } = yield* (yield* Postings.Service).getJob(jobId).pipe(Effect.orDie);
  const [analysis] = yield* (yield* Pipeline.Service).listJobAnalyses([jobId]);
  const jobClassifiers = yield* store.findJobClassifiers(jobId);
  return {
    ...entry,
    posting,
    structured: analysis?.structured ?? null,
    jobClassifiers,
    matches: toEntryMatches(versions, matches),
  };
});

/** A match of one of the user's resumes that is not deleted, for a job in the user's job list. */
export const findMatch = Effect.fn("findMatch")(function* (
  userId: UserId,
  resumeId: ResumeId,
  jobId: JobId,
): Effect.fn.Return<
  ResumeMatch,
  MatchNotFound,
  Profile.Service | JobListStore.Service | Pipeline.Service
> {
  const profile = yield* Profile.Service;
  const pipeline = yield* Pipeline.Service;
  const profileId = yield* profile.getProfileId(userId);
  if (!profileId) return yield* new MatchNotFound({ resumeId, jobId });
  // Entry and match before Profile, as in findJobEntries: a stored match's resume is ready
  // or later deleted, never processing.
  const entry = yield* (yield* JobListStore.Service).findJobEntry(profileId, jobId);
  if (!entry) return yield* new MatchNotFound({ resumeId, jobId });
  const resumeVersionId = originalVersionId(resumeId);
  const match = yield* pipeline.getMatch(profileId, resumeVersionId, jobId);
  if (!match) return yield* new MatchNotFound({ resumeId, jobId });
  // A deleted resume's matches are not shown.
  const version = yield* profile.getResumeVersion(resumeVersionId);
  if (version?.profileId !== profileId) return yield* new MatchNotFound({ resumeId, jobId });
  const [analysis] = yield* pipeline.listJobAnalyses([jobId]);
  const structuredJob = analysis?.structured ?? null;
  const [resumeAnalysis] = yield* pipeline.listResumeAnalyses([resumeVersionId]);
  const structuredResume = resumeAnalysis?.status === "ready" ? resumeAnalysis.structured : null;
  const { criterionAssessments } = match;
  const citedResumeLines = new Set(
    criterionAssessments?.flatMap((assessment) => assessment.resumeEvidenceIds),
  );
  return {
    resumeId,
    jobId,
    assessmentStatus: match.assessmentStatus,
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
