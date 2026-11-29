/**
 * Reads of the user's job list composed from their owners: entries, triage, labels, artifacts and
 * copies of postings, job classifiers and matches from job-list's store, resume versions from
 * Profile, job postings with their Markdown from Postings, structured jobs and match details from
 * Pipeline.
 */
import { Effect } from "effect";

import type { UserId } from "#lib/auth";
import { Pipeline } from "#packages/pipeline/service";
import { Postings } from "#packages/postings/service";
import {
  matchesJob,
  type ProfileId,
  type ResumeId,
  type ResumeVersionId,
} from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import type { JobId } from "#packages/structured-job/schema";

import {
  type EntryMatch,
  JobNotInJobList,
  type ListJobEntriesInput,
  MatchNotFound,
} from "../schema";
import { JobListStore, type StoredMatchSummary } from "./store";

/**
 * The versions whose matches the job list shows: matched ones (ready analysis) and ones whose
 * matching stopped, which keep their stored matches. Oldest resume first, original first, then
 * oldest version.
 */
const listScoringResumeVersions = Effect.fnUntraced(function* (profileId: ProfileId) {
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
  return versions.flatMap((version) => {
    const matching = !version.nonMatchable && ready.has(version.resumeVersionId);
    return matching || version.nonMatchable ? [{ ...version, matching }] : [];
  });
});

/** One page of the user's job list; empty for unknown users. */
export const findJobEntries = Effect.fn("findJobEntries")(function* ({
  userId,
  resumeId,
  ...page
}: ListJobEntriesInput) {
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
            unclassified: 0,
          }
        : null,
    };
  const versions = yield* listScoringResumeVersions(profileId);
  const result = yield* (yield* JobListStore.Service).findJobListPage(profileId, {
    ...page,
    resumeId,
    versions,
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
      matches: bestMatches(toEntryMatches(versions, item.matches)),
    })),
    next: result.next,
    total: result.total,
    counts: result.counts,
  };
});

/** In `versions` order. */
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
        resumeVersionId,
        assessmentStatus,
        asOf,
        summary,
        classifiers,
      })),
  );
}

/**
 * Each resume's best version match, keeping `matches` order: highest `cv-relevance` score, none
 * last; ties keep the earlier one (original, then oldest version), as best-match sorting's max.
 */
function bestMatches(matches: ReadonlyArray<EntryMatch>): Array<EntryMatch> {
  const score = (match: EntryMatch) => match.classifiers["cv-relevance"]?.score ?? -Infinity;
  const best = new Map<ResumeId, EntryMatch>();
  for (const match of matches) {
    const current = best.get(match.resumeId);
    if (!current || score(match) > score(current)) best.set(match.resumeId, match);
  }
  return [...best.values()];
}

/** One job of the user's job list with its triage, labels, artifacts and matches. */
export const findJob = Effect.fn("findJob")(function* (userId: UserId, jobId: JobId) {
  const profile = yield* Profile.Service;
  const profileId = yield* profile.getProfileId(userId);
  if (!profileId) return yield* new JobNotInJobList();
  const store = yield* JobListStore.Service;
  const entry = yield* store.findJobEntry(profileId, jobId);
  if (!entry) return yield* new JobNotInJobList();
  const versions = (yield* listScoringResumeVersions(profileId)).filter(({ matchingScope }) =>
    matchesJob(matchingScope, jobId),
  );
  const matches = yield* store.findMatches(versions, [jobId]);
  const versionMatches = toEntryMatches(versions, matches);
  const { posting } = yield* (yield* Postings.Service).getJob(jobId).pipe(Effect.orDie);
  const [analysis] = yield* (yield* Pipeline.Service).listJobAnalyses([jobId]);
  const jobClassifiers = yield* store.findJobClassifiers(jobId);
  const artifacts = yield* store.findArtifacts(profileId, jobId);
  const appliedResumeVersion =
    entry.appliedResumeVersionId === null
      ? undefined
      : yield* profile.getResumeVersionTitles(profileId, entry.appliedResumeVersionId);
  return {
    ...entry,
    posting,
    structured: analysis?.structured ?? null,
    jobClassifiers,
    artifacts,
    artifactCount: artifacts.length,
    matches: bestMatches(versionMatches),
    versionMatches,
    appliedResumeVersion: appliedResumeVersion ?? null,
  };
});

/** A match of one of the user's resume versions that is not deleted, for a job in the user's job list. */
export const findMatch = Effect.fn("findMatch")(function* (
  userId: UserId,
  resumeVersionId: ResumeVersionId,
  jobId: JobId,
) {
  const profile = yield* Profile.Service;
  const pipeline = yield* Pipeline.Service;
  const profileId = yield* profile.getProfileId(userId);
  if (!profileId) return yield* new MatchNotFound({ resumeVersionId, jobId });
  // Entry and match before Profile: a stored match's version is ready or later deleted, never
  // processing.
  const entry = yield* (yield* JobListStore.Service).findJobEntry(profileId, jobId);
  if (!entry) return yield* new MatchNotFound({ resumeVersionId, jobId });
  const match = yield* pipeline.getMatch(profileId, resumeVersionId, jobId);
  if (!match) return yield* new MatchNotFound({ resumeVersionId, jobId });
  // A deleted version's or resume's matches are not shown.
  const version = yield* profile.getResumeVersion(resumeVersionId);
  if (version?.profileId !== profileId || !matchesJob(version.matchingScope, jobId))
    return yield* new MatchNotFound({ resumeVersionId, jobId });
  const [analysis] = yield* pipeline.listJobAnalyses([jobId]);
  const structuredJob = analysis?.structured ?? null;
  const [resumeAnalysis] = yield* pipeline.listResumeAnalyses([resumeVersionId]);
  const structuredResume = resumeAnalysis?.status === "ready" ? resumeAnalysis.structured : null;
  const { criterionAssessments } = match;
  const citedResumeLines = new Set(
    criterionAssessments?.flatMap((assessment) => assessment.resumeEvidenceIds),
  );
  return {
    resumeId: version.resumeId,
    resumeVersionId,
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
