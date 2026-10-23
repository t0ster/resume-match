import type { ResumeSummary } from "@repo/backend/api/client"

/** Which resume's job list the page shows. */
export type ResumeSelection =
  /** The user has no resumes. */
  | { kind: "none" }
  | { kind: "resume"; resume: ResumeSummary }
  /** The requested resume is not among the user's resumes. */
  | { kind: "unavailable"; resumeId: string }

/** The requested resume, or the oldest one when none is requested. */
export function selectResume(
  resumes: ReadonlyArray<ResumeSummary>,
  requestedId: string | undefined
): ResumeSelection {
  if (requestedId === undefined) {
    const oldest = resumes.at(0)
    return oldest ? { kind: "resume", resume: oldest } : { kind: "none" }
  }
  const resume = resumes.find((item) => item.id === requestedId)
  return resume
    ? { kind: "resume", resume }
    : { kind: "unavailable", resumeId: requestedId }
}
