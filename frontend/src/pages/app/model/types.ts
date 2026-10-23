/** Presentation-side names for parts of the backend job list contract. */
import type { JobListEntry } from "@repo/backend/api/client"

/** Posting facts of a job list entry. */
export type JobListJob = JobListEntry["job"]

/** Criterion counts by importance and assessment, once matched. */
export type MatchSummary = NonNullable<JobListEntry["match"]["summary"]>

/** Classifier results of a job list entry, keyed by classifier ID. */
export type ClassifierResults = JobListEntry["classifiers"]

/** One dimension of job professionalism. */
export type ProfessionalismAspect = keyof NonNullable<
  ClassifierResults["job-professionalism-extended"]
>["aspects"]

export type EmploymentType = NonNullable<JobListJob["employmentType"]>
export type LocationType = JobListJob["locationTypes"][number]
export type JobSalary = NonNullable<JobListJob["salary"]>
