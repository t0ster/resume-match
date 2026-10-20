/**
 * View model of job triage, shaped after the `job_candidate_fits`, `jobs` and `labels` tables:
 * one fit per resume and job, holding screening results and the user's triage state.
 */

/** Pipeline stage of a job for a resume; declaration order is board order. */
export const stages = [
  "interested",
  "applied",
  "interviewing",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
] as const
export type Stage = (typeof stages)[number]

export const stageLabels: Record<Stage, string> = {
  interested: "Interested",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  accepted: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
}

export type EmploymentType =
  | "full_time"
  | "part_time"
  | "contractor"
  | "temporary"
  | "intern"
  | "volunteer"
  | "per_diem"
  | "other"

export const employmentTypeLabels: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contractor: "Contract",
  temporary: "Temporary",
  intern: "Internship",
  volunteer: "Volunteer",
  per_diem: "Per diem",
  other: "Other",
}

export type LocationType = "telecommute" | "onsite" | "hybrid"

export const locationTypeLabels: Record<LocationType, string> = {
  telecommute: "Remote",
  onsite: "Office",
  hybrid: "Hybrid",
}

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

/** Tailwind classes per label color: a dot and a soft chip. */
export const labelColorClasses: Record<
  LabelColor,
  { dot: string; chip: string }
> = {
  red: { dot: "bg-red-500", chip: "bg-red-500/10 text-red-700" },
  amber: { dot: "bg-amber-500", chip: "bg-amber-500/15 text-amber-800" },
  emerald: {
    dot: "bg-emerald-500",
    chip: "bg-emerald-500/10 text-emerald-700",
  },
  sky: { dot: "bg-sky-500", chip: "bg-sky-500/10 text-sky-700" },
  violet: { dot: "bg-violet-500", chip: "bg-violet-500/10 text-violet-700" },
  pink: { dot: "bg-pink-500", chip: "bg-pink-500/10 text-pink-700" },
  zinc: { dot: "bg-zinc-500", chip: "bg-zinc-500/10 text-zinc-700" },
}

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

/** Sidebar destinations; every folder except "hidden" excludes hidden fits. */
export type Folder =
  | { kind: "inbox" }
  | { kind: "starred" }
  | { kind: "all" }
  | { kind: "hidden" }
  | { kind: "stage"; stage: Stage }
  | { kind: "label"; labelId: string }

export function sameFolder(a: Folder, b: Folder): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === "stage" && b.kind === "stage") return a.stage === b.stage
  if (a.kind === "label" && b.kind === "label") return a.labelId === b.labelId
  return true
}

export function inFolder(fit: Fit, folder: Folder): boolean {
  if (folder.kind === "hidden") return fit.hiddenAt !== null
  if (fit.hiddenAt !== null) return false
  switch (folder.kind) {
    case "inbox":
      return fit.stage === null
    case "starred":
      return fit.starredAt !== null
    case "all":
      return true
    case "stage":
      return fit.stage === folder.stage
    case "label":
      return fit.labelIds.includes(folder.labelId)
  }
}

export interface FitSummary {
  met: number
  notMet: number
  unknown: number
  total: number
  /** Required criterions that are not met. */
  requiredNotMet: number
}

export function summarizeFit(job: Job, fit: Fit): FitSummary | null {
  if (!fit.criterionMatches || !job.criteria) return null
  const importance = new Map(job.criteria.map((c) => [c.id, c.importance]))
  const summary: FitSummary = {
    met: 0,
    notMet: 0,
    unknown: 0,
    total: fit.criterionMatches.length,
    requiredNotMet: 0,
  }
  for (const match of fit.criterionMatches) {
    if (match.assessment === "met") summary.met++
    else if (match.assessment === "unknown") summary.unknown++
    else {
      summary.notMet++
      if (importance.get(match.criterionId) === "required")
        summary.requiredNotMet++
    }
  }
  return summary
}

/** Share of criterions met, 0–1; jobs without screening sort last. */
export function fitScore(job: Job, fit: Fit): number {
  const summary = summarizeFit(job, fit)
  return summary && summary.total ? summary.met / summary.total : -1
}

const countryNames = new Intl.DisplayNames(["en"], { type: "region" })
const regionLabels: Partial<Record<string, string>> = {
  EUROPE: "Europe",
  EU: "EU",
  WORLDWIDE: "Worldwide",
}

export function countryLabel(code: string): string {
  return regionLabels[code] ?? countryNames.of(code) ?? code
}

const salaryPeriods: Record<JobSalary["period"], string> = {
  hour: "hr",
  month: "mo",
  year: "yr",
}

export function salaryLabel(salary: JobSalary): string {
  const format = new Intl.NumberFormat("en", {
    style: "currency",
    currency: salary.currency,
    maximumFractionDigits: 0,
  })
  return `${format.format(salary.min)}–${format.format(salary.max)} / ${salaryPeriods[salary.period]}`
}

/** Gmail-style date: time today, "Oct 9" this year, otherwise a full date. */
export function shortDate(iso: string, now: Date): string {
  const date = new Date(iso)
  if (date.toDateString() === now.toDateString())
    return date.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })
  if (date.getFullYear() === now.getFullYear())
    return date.toLocaleDateString("en", { month: "short", day: "numeric" })
  return date.toLocaleDateString("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

export function longDate(iso: string): string {
  return new Date(iso).toLocaleString("en", {
    dateStyle: "medium",
    timeStyle: "short",
  })
}
