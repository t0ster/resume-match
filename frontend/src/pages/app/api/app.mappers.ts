/** Builds the page's own shapes from backend contracts; runs in server functions. */
import type {
  JobListCounts as JobListCountsOutput,
  JobListEntry,
  JobListMatch,
} from "@repo/backend/job-search/schema"
import type { ResumeSummary } from "@repo/backend/profile/schema"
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
}: ResumeSummary): ResumePickerItem {
  return { id, title, createdAt, status }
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

export function toJobListItem(entry: JobListEntry): JobListItem {
  const { job } = entry
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    datePosted: job.datePosted,
    salary: job.salary,
    locationTypes: job.locationTypes,
    offline: job.offline,
    matches: entry.matches.map(toResumeMatchItem),
    stage: entry.stage,
    seen: entry.seenAt !== null,
    starred: entry.starredAt !== null,
    archived: entry.archivedAt !== null,
    trashed: entry.trashedAt !== null,
    labelIds: entry.labelIds,
  }
}

function toResumeMatchItem(match: JobListMatch): ResumeMatchItem {
  const cvRelevance = match.classifiers["cv-relevance"]?.score
  const seniorityFit = match.classifiers["seniority-fit"]?.score
  return {
    resumeId: match.resumeId,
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
  classifiers: JobListEntry["jobClassifiers"]
): Pick<RowScores, "jobProfessionalism"> {
  const jobProfessionalism = classifiers["job-professionalism-extended"]?.score
  return jobProfessionalism === undefined ? {} : { jobProfessionalism }
}

/**
 * A ready match always has criterion assessments, so a summary; processing and failed ones never
 * do, since a recompute clears them. Any other combination is a backend defect.
 */
function toMatchState({ status, asOf, summary }: JobListMatch): MatchState {
  if (status === "ready" && asOf !== null && summary !== null)
    return { kind: "matched", asOf, counts: matchCounts(summary) }
  if (status !== "ready" && asOf === null && summary === null)
    return { kind: status === "processing" ? "matching" : "failed" }
  throw new Error(`Job list entry has an inconsistent ${status} match`)
}

function matchCounts({
  required,
  preferred,
}: NonNullable<JobListMatch["summary"]>): MatchCounts {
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
