/**
 * Triage view model, shaped after the `job_candidate_fits`, `jobs` and `labels` tables: one fit
 * per resume and job, holding screening results and the user's triage state.
 */

/** Pipeline stage of a job for a resume; declaration order is board order. */
export const stages = [
  "applied",
  "interviewing",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
] as const

export type Stage = (typeof stages)[number]

export type EmploymentType =
  | "full_time"
  | "part_time"
  | "contractor"
  | "temporary"
  | "intern"
  | "volunteer"
  | "per_diem"
  | "other"

export type LocationType = "telecommute" | "onsite" | "hybrid"

/** Whether a candidate meets one criterion; missing evidence is `unknown`, not `not_met`. */
export type Assessment = "met" | "not_met" | "unknown"

export interface JobCriterion {
  id: string
  description: string
  importance: "required" | "preferred"
}

export interface CriterionMatch {
  criterionId: string
  assessment: Assessment
  /** Resume line IDs ("L1", ...); empty when nothing in the resume relates. */
  candidateEvidenceIds: Array<string>
  reason: string
  /** Question to ask the candidate when the assessment is unknown. */
  followUpQuestion?: string
}

export interface JobSalary {
  min: number
  max: number
  currency: string
  period: "hour" | "month" | "year"
}

export interface Job {
  id: string
  title: string
  company: string
  url: string
  datePosted: string
  lastFetchedAt: string
  /** Posting was inactive as of `lastFetchedAt`. */
  offline: boolean
  markdown: string
  employmentType: EmploymentType | null
  locationTypes: Array<LocationType>
  /** ISO 3166-1 alpha-2 codes, or "EUROPE", "EU", "WORLDWIDE". */
  candidateCountries: Array<string>
  salary?: JobSalary
  /** Structured job criterions; null until computed. */
  criteria: Array<JobCriterion> | null
}

/** One resume–job row: screening results and triage state. */
export interface Fit {
  jobId: string
  candidateId: string
  /** One entry per criterion, in job order; null until computed. */
  criterionMatches: Array<CriterionMatch> | null
  seenAt: string | null
  /** Null while untriaged (in the inbox). */
  stage: Stage | null
  stageChangedAt: string | null
  /** "Don't show again"; the row is kept so the job never resurfaces. */
  hiddenAt: string | null
  starredAt: string | null
  appliedAt: string | null
  note: string | null
  labelIds: Array<string>
  createdAt: string
}

export interface Label {
  id: string
  name: string
  color: LabelColor
}

export const labelColors = [
  "red",
  "amber",
  "emerald",
  "sky",
  "violet",
  "pink",
  "zinc",
] as const

export type LabelColor = (typeof labelColors)[number]

export interface ResumeLine {
  id: string
  text: string
}

/** A user's resume as the triage view needs it. */
export interface Resume {
  id: string
  title: string
  lines: Array<ResumeLine>
}
