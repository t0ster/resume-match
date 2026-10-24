/**
 * The page's own shapes, built by the server functions from backend contracts. Components never
 * see backend shapes; field types are taken from the contracts that own them.
 */
import type {
  JobListEntry,
  ResumeSummary,
  Stage,
} from "@repo/backend/api/client"

type JobListEntryJob = JobListEntry["job"]

/** One resume in the resume picker. */
export type ResumePickerItem = Pick<
  ResumeSummary,
  /** `title` is the resume bucket title; processing resumes have no job list yet. */
  "id" | "title" | "createdAt" | "status"
>

/** One row of the selected resume's job list: only what rows, folders, counts, sort and search use. */
export type JobListItem = Pick<
  JobListEntryJob,
  /** `id` is the job ID; it identifies the row, the check and the open job. */
  | "id"
  | "title"
  | "company"
  | "datePosted"
  | "salary"
  | "locationTypes"
  | "offline"
> & {
  match: MatchState
  scores: RowScores
  /** Null is untriaged (inbox). */
  stage: Stage | null
  seen: boolean
  starred: boolean
  hidden: boolean
  labelIds: JobListEntry["labelIds"]
}

/**
 * What the page can say about a match. A stored match is never replaced, so "matched" never
 * coexists with matching running again.
 */
export type MatchState =
  /** No match stored; matching is running. */
  | { kind: "matching" }
  /** No match stored; matching ended without one. */
  | { kind: "failed" }
  | {
      kind: "matched"
      asOf: NonNullable<JobListEntry["match"]["asOf"]>
      counts: MatchCounts
    }

/** Criterion counts across both importances; a job without criterions has total 0. */
export interface MatchCounts {
  met: number
  notMet: number
  unknown: number
  /** All three counts summed. */
  total: number
  /** Required criterions that are not met. */
  requiredNotMet: number
  /** Share of criterions met, 0–1; null when total is 0. */
  score: number | null
}

/** Row classifier scores, 0–1; a missing key means no result, not a zero score. */
export type RowScores = Partial<
  Record<"cvRelevance" | "seniorityFit" | "jobProfessionalism", number>
>

export type JobSalary = NonNullable<JobListItem["salary"]>
export type LocationType = JobListItem["locationTypes"][number]
