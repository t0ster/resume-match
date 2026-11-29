/** Builds the page's own shapes from backend contracts; runs in server functions. */
import type {
  JobListCounts as JobListCountsOutput,
  JobEntry,
  EntryMatch,
} from "@repo/backend/job-list/schema"
import type { Resume } from "@repo/backend/profile/schema"
import { encodeFolder } from "#pages/app/model/folders.ts"
import type { Folder } from "#pages/app/model/folders.ts"
import type {
  JobListCounts,
  JobListItem,
  MatchCounts,
  MatchState,
  ResumeMatchItem,
  ResumePickerItem,
  RowScores,
} from "#pages/app/model/types.ts"

export function toResumePickerItem({
  id,
  title,
  createdAt,
  status,
  versions,
}: Resume): ResumePickerItem {
  return { id, title, createdAt, status, versions }
}

/** Counts keyed for lookup; the folder "any" is never counted. */
export function toJobListCounts(counts: JobListCountsOutput): JobListCounts {
  return {
    ...counts,
    folders: new Map(
      counts.folders.flatMap(({ folder, total, unseen }) => {
        if (folder.kind === "any") return []
        const counted: Folder =
          folder.kind === "stage" || folder.kind === "label"
            ? folder
            : { kind: folder.kind }
        return [[encodeFolder(counted), { total, unseen }] as const]
      })
    ),
    resumes: new Map(
      counts.resumes.map(({ resumeId, total }) => [resumeId, total])
    ),
  }
}

export function toJobListItem(entry: JobEntry): JobListItem {
  const { posting: job } = entry
  return {
    id: entry.jobId,
    title: job.title,
    company: job.company,
    datePosted: job.datePosted,
    salary: job.salary,
    locationTypes: job.locationTypes,
    offline: job.offline,
    matches: entry.matches.map(toResumeMatchItem),
    stage: entry.stage,
    applied: entry.stageAt.applied !== null,
    appliedResumeVersionId: entry.appliedResumeVersionId,
    seen: entry.seenAt !== null,
    starred: entry.starredAt !== null,
    archived: entry.archivedAt !== null,
    trashed: entry.trashedAt !== null,
    labelIds: entry.labelIds,
    artifactCount: entry.artifactCount,
  }
}

export function toResumeMatchItem(match: EntryMatch): ResumeMatchItem {
  const cvRelevance = match.classifiers["cv-relevance"]?.score
  const seniorityFit = match.classifiers["seniority-fit"]?.score
  return {
    resumeId: match.resumeId,
    resumeVersionId: match.resumeVersionId,
    match: toMatchState(match),
    scores: {
      ...(cvRelevance !== undefined && { cvRelevance }),
      ...(seniorityFit !== undefined && { seniorityFit }),
    },
    classifiers: match.classifiers,
  }
}

/**
 * Completed job classifier scores; absent results are not represented as zero. Job
 * professionalism is the extended classifier's equal-weight aspect average.
 */
export function toJobScores(
  classifiers: JobEntry["jobClassifiers"]
): Pick<RowScores, "jobProfessionalism"> {
  const jobProfessionalism = classifiers["job-professionalism-extended"]?.score
  return jobProfessionalism === undefined ? {} : { jobProfessionalism }
}

/**
 * A ready match always has criterion assessments, so a summary; unassessed (null), processing and
 * failed ones never do. Any other combination is a backend defect.
 */
function toMatchState({
  assessmentStatus: status,
  asOf,
  summary,
}: EntryMatch): MatchState {
  if (status === "ready" && asOf !== null && summary !== null)
    return { kind: "matched", asOf, counts: matchCounts(summary) }
  if (status !== "ready" && asOf === null && summary === null)
    return {
      kind:
        status === null
          ? "unassessed"
          : status === "processing"
            ? "matching"
            : "failed",
    }
  throw new Error(`Job list entry has an inconsistent ${status} match`)
}

function matchCounts({
  required,
  preferred,
}: NonNullable<EntryMatch["summary"]>): MatchCounts {
  const met = required.met + preferred.met
  const notMet = required.not_met + preferred.not_met
  const unknown = required.unknown + preferred.unknown
  const total = met + notMet + unknown
  return {
    met,
    notMet,
    unknown,
    total,
    requiredNotMet: required.not_met,
    score: total === 0 ? null : met / total,
  }
}
