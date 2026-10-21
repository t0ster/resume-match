/**
 * Triage view model. Page-local, but aligned with the backend: names and shapes follow the
 * `structured-job`, `matching-core`, `job-processing` and `profile` contracts and the
 * `resume_jobs` and `labels` tables. Fields this page does not use are left out.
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

/** schema.org JobPosting `employmentType`, snake_case. */
export type EmploymentType =
  | "full_time"
  | "part_time"
  | "contractor"
  | "temporary"
  | "intern"
  | "volunteer"
  | "per_diem"
  | "other"

/** Work arrangement; "telecommute" is remote. */
export type LocationType = "telecommute" | "onsite" | "hybrid"

/** Whether a resume meets one criterion; missing evidence is `unknown`, not `not_met`. */
export type Assessment = "met" | "not_met" | "unknown"

/** One job requirement, independently assessable against a resume. */
export interface JobCriterion {
  id: string
  description: string
  importance: "required" | "preferred"
}

/** A job's criterions; null on the job until extracted. */
export interface StructuredJob {
  criterions: Array<JobCriterion>
}

/** One job criterion judged against a resume. */
export interface CriterionAssessment {
  criterionId: string
  assessment: Assessment
  /** Line IDs in the resume's structured resume; empty when nothing in the resume relates. */
  resumeEvidenceIds: Array<string>
  reason: string
  /** Question to ask the candidate when the assessment is unknown. */
  followUpQuestion?: string
}

export type SalaryPeriod = "hour" | "day" | "week" | "month" | "year"

/**
 * A published range, or, when unpublished, the job source's level relative to its other jobs
 * (e.g. Djinni: 1 below average … 4 top range).
 */
export type JobSalary =
  | {
      min: number
      max: number
      /** The employer still considers up to this. */
      consideredMax?: number
      currency: string
      period: SalaryPeriod
    }
  | { level: number; maxLevel: number }

/** A job posting from a job source, with its structured job once extracted. */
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
  salary: JobSalary | null
  employmentType: EmploymentType | null
  locationTypes: Array<LocationType>
  /** ISO 3166-1 alpha-2 codes, or "EUROPE", "EU", "WORLDWIDE". */
  candidateCountries: Array<string>
  structured: StructuredJob | null
}

/**
 * A resume assessed against one job. The job's criterions are on `Job.structured`.
 * Re-matching returns it to processing and keeps the previous criterion assessments.
 */
export interface Match {
  status: "processing" | "ready"
  /** Month the criterion assessments are as of, "YYYY-MM"; null until first matched. */
  asOf: string | null
  /** One entry per job criterion, in job order; null until first matched. */
  criterionAssessments: Array<CriterionAssessment> | null
}

/** The user's handling of one job for one resume. */
export interface Triage {
  seenAt: string | null
  /** Null while untriaged (in the inbox). */
  stage: Stage | null
  stageChangedAt: string | null
  /** "Don't show again"; kept so the job never resurfaces. */
  hiddenAt: string | null
  starredAt: string | null
  appliedAt: string | null
  note: string | null
  labelIds: Array<string>
}

/** One job in a resume's job list: the job, its match and the user's triage. */
export interface JobListEntry {
  resumeId: string
  job: Job
  match: Match
  triage: Triage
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

/** A user's tag for jobs in job lists. */
export interface Label {
  id: string
  name: string
  color: LabelColor
}

/** One numbered line of a structured resume, e.g. "L12". */
export interface ResumeLine {
  id: string
  text: string
}

/** A resume; its structured resume exists once ready. */
export type Resume =
  | { id: string; status: "processing" }
  | { id: string; status: "ready"; structured: { lines: Array<ResumeLine> } }

/** One of the user's resume buckets with its original resume, whose job list is shown. */
export interface ResumeBucket {
  id: string
  title: string
  original: Resume
}
