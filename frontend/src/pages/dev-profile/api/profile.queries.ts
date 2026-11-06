import { queryOptions } from "@tanstack/react-query"
import {
  getProfile,
  getResume,
  getResumeVersion,
  listResumes,
} from "#pages/dev-profile/api/profile.functions.ts"

/** How often processing resumes are read again until ready. */
const processingPollMs = 2_000

/** Root key of all profile queries; invalidate it after profile mutations. */
export const profileQueryKey = ["profile"] as const

/** The development user's candidate facts and preferences. */
export const profileQueryOptions = queryOptions({
  queryKey: [...profileQueryKey, "preferences"],
  queryFn: () => getProfile(),
})

/** Whether any version of the resumes is processing. */
const anyVersionProcessing = (
  resumes: ReadonlyArray<{ versions: ReadonlyArray<{ status: string }> }>
) =>
  resumes.some((resume) =>
    resume.versions.some((version) => version.status === "processing")
  )

/** The development user's resumes; polled while any version is processing. */
export const resumesQueryOptions = queryOptions({
  queryKey: [...profileQueryKey, "resumes"],
  queryFn: () => listResumes(),
  refetchInterval: (query) =>
    query.state.data && anyVersionProcessing(query.state.data)
      ? processingPollMs
      : false,
})

/** One resume with its content once ready; null when absent. Polled while any version is processing. */
export function resumeQueryOptions(resumeId: string) {
  return queryOptions({
    queryKey: [...profileQueryKey, "resume", resumeId],
    queryFn: () => getResume({ data: { resumeId } }),
    refetchInterval: (query) =>
      query.state.data && anyVersionProcessing([query.state.data])
        ? processingPollMs
        : false,
  })
}

/** One resume version with its Markdown once ready; null when absent. Polled while processing. */
export function resumeVersionQueryOptions(resumeVersionId: string) {
  return queryOptions({
    queryKey: [...profileQueryKey, "resumeVersion", resumeVersionId],
    queryFn: () => getResumeVersion({ data: { resumeVersionId } }),
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? processingPollMs : false,
  })
}
