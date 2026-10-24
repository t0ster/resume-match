/** Builds the page's own shapes from backend contracts; runs in server functions. */
import type { JobListEntry, ResumeSummary } from "@repo/backend/api/client"
import type {
  JobListItem,
  MatchCounts,
  MatchState,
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

export function toJobListItem(entry: JobListEntry): JobListItem {
  const { job, classifiers } = entry
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    datePosted: job.datePosted,
    salary: job.salary,
    locationTypes: job.locationTypes,
    offline: job.offline,
    match: toMatchState(entry.match),
    scores: toRowScores(classifiers),
    stage: entry.stage,
    seen: entry.seenAt !== null,
    starred: entry.starredAt !== null,
    hidden: entry.hiddenAt !== null,
    labelIds: entry.labelIds,
  }
}

/** Completed row classifier scores only; absent results are not represented as zero. */
export function toRowScores(
  classifiers: JobListEntry["classifiers"]
): RowScores {
  const cvRelevance = classifiers["cv-relevance"]?.score
  const seniorityFit = classifiers["seniority-fit"]?.score
  const jobProfessionalism = classifiers["job-professionalism"]?.score
  return {
    ...(cvRelevance !== undefined && { cvRelevance }),
    ...(seniorityFit !== undefined && { seniorityFit }),
    ...(jobProfessionalism !== undefined && { jobProfessionalism }),
  }
}

/**
 * A stored match is never replaced and its status stays ready, so processing and failed carry no
 * summary and ready always does; any other combination is a backend defect.
 */
function toMatchState({
  status,
  asOf,
  summary,
}: JobListEntry["match"]): MatchState {
  if (status === "ready" && asOf !== null && summary !== null)
    return { kind: "matched", asOf, counts: matchCounts(summary) }
  if (status !== "ready" && asOf === null && summary === null)
    return { kind: status === "processing" ? "matching" : "failed" }
  throw new Error(`Job list entry has an inconsistent ${status} match`)
}

function matchCounts({
  required,
  preferred,
}: NonNullable<JobListEntry["match"]["summary"]>): MatchCounts {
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
