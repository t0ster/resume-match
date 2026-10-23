import { useQuery } from "@tanstack/react-query"
import type { JobListEntry } from "@repo/backend/api/client"
import { jobListQueryOptions } from "#pages/app/api/app.queries.ts"
import type { ResumeSelection } from "../model/resume-selection"

/** A failed read, with a way to read again. */
export interface ReadFailure {
  message: string
  retry: () => void
}

/** The selected resume's job list, or why it cannot be shown. */
export type JobListState =
  | { kind: "loading" }
  | ({ kind: "failed" } & ReadFailure)
  /** Missing, deleted or not the user's resume. */
  | { kind: "unavailable" }
  /** The resume has no job list until it is ready. */
  | { kind: "resume-processing" }
  /** `refreshFailure` is set while the last read again failed; the entries are from before it. */
  | {
      kind: "ready"
      entries: Array<JobListEntry>
      refreshFailure: ReadFailure | undefined
    }

/** Reads the selected ready resume's job list; nothing is read for other selections. */
export function useJobList(selection: ResumeSelection): JobListState {
  const resumeId =
    selection.kind === "resume" && selection.resume.status === "ready"
      ? selection.resume.id
      : undefined
  const query = useQuery({
    ...jobListQueryOptions(resumeId ?? ""),
    enabled: resumeId !== undefined,
  })

  if (selection.kind !== "resume") return { kind: "unavailable" }
  if (selection.resume.status === "processing")
    return { kind: "resume-processing" }
  const failure: ReadFailure | undefined = query.isError
    ? { message: query.error.message, retry: () => void query.refetch() }
    : undefined
  if (query.data === null) return { kind: "unavailable" }
  if (query.data)
    return { kind: "ready", entries: query.data, refreshFailure: failure }
  if (failure) return { kind: "failed", ...failure }
  return { kind: "loading" }
}
