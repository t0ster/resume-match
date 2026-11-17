import { matchesJob } from "@repo/backend/profile/schema"
import type { JobListItem, ResumeMatchItem, ResumePickerItem } from "./types"

/** Eligible versions, including ones still processing and not matched yet. */
export function versionsForJob(
  versions: ResumePickerItem["versions"],
  jobId: JobListItem["id"]
) {
  return versions.filter(({ matchingScope }) =>
    matchesJob(matchingScope, jobId)
  )
}

/** Which resumes filter and score the job list; scopes never change triage. */
export type ResumeScope =
  /** Every job, scored by every resume. */
  | { kind: "all" }
  /** Jobs with a match for this resume, scored by it. */
  | { kind: "resume"; resume: ResumePickerItem }
  /** The requested resume is not among the user's resumes. */
  | { kind: "unavailable"; resumeId: string }

/** The requested resume, or all resumes when none is requested. */
export function selectScope(
  resumes: ReadonlyArray<ResumePickerItem>,
  requestedId: string | undefined
): ResumeScope {
  if (requestedId === undefined) return { kind: "all" }
  const resume = resumes.find((item) => item.id === requestedId)
  return resume
    ? { kind: "resume", resume }
    : { kind: "unavailable", resumeId: requestedId }
}

/** The ID of the scope's resume; undefined for all resumes. */
export function scopeResumeId(scope: ResumeScope): string | undefined {
  return scope.kind === "resume"
    ? scope.resume.id
    : scope.kind === "unavailable"
      ? scope.resumeId
      : undefined
}

/** The job's matches that count in the scope. */
export function scopedMatches(
  item: JobListItem,
  scope: ResumeScope
): ResumeMatchItem[] {
  const resumeId = scopeResumeId(scope)
  return resumeId === undefined
    ? item.matches
    : item.matches.filter((match) => match.resumeId === resumeId)
}

/** All resumes show every job; one resume shows the jobs it has a match for. */
export function inScope(item: JobListItem, scope: ResumeScope): boolean {
  return scope.kind === "all" || scopedMatches(item, scope).length > 0
}

/** The scope's best match by CV relevance; undefined when no in-scope match has one. */
function bestScored(item: JobListItem, scope: ResumeScope) {
  let best: ResumeMatchItem | undefined
  for (const match of scopedMatches(item, scope)) {
    const score = match.scores.cvRelevance
    if (score !== undefined && score > (best?.scores.cvRelevance ?? -1))
      best = match
  }
  return best
}

/** Highest CV relevance among the scope's matches, 0–1; undefined when none has one. */
export function bestCvRelevance(
  item: JobListItem,
  scope: ResumeScope
): number | undefined {
  return bestScored(item, scope)?.scores.cvRelevance
}

/** The resume to inspect when opening a job: best CV relevance in scope, else its first match. */
export function bestResumeId(
  item: JobListItem,
  scope: ResumeScope
): string | undefined {
  return (bestScored(item, scope) ?? scopedMatches(item, scope).at(0))?.resumeId
}

/** The versions a job can be recorded as applied with: its eligible ones, grouped by resume. */
export function appliedVersionChoices(
  resumes: ReadonlyArray<ResumePickerItem>,
  jobId: JobListItem["id"]
) {
  return resumes.flatMap((resume) => {
    const versions = versionsForJob(resume.versions, jobId)
    return versions.length > 0 ? [{ resume, versions }] : []
  })
}

/** A live version with its resume; undefined when deleted or unknown. */
export function findVersion(
  resumes: ReadonlyArray<ResumePickerItem>,
  versionId: string
) {
  for (const resume of resumes) {
    const version = resume.versions.find(({ id }) => id === versionId)
    if (version) return { resume, version }
  }
  return undefined
}
