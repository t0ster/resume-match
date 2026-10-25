import { queryOptions } from "@tanstack/react-query"
import {
  getProfile,
  getResume,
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

/** The development user's resumes; polled while any resume is processing. */
export const resumesQueryOptions = queryOptions({
  queryKey: [...profileQueryKey, "resumes"],
  queryFn: () => listResumes(),
  refetchInterval: (query) =>
    query.state.data?.some((resume) => resume.status === "processing")
      ? processingPollMs
      : false,
})

/** One resume with its content once ready; null when absent. Polled while processing. */
export function resumeQueryOptions(resumeId: string) {
  return queryOptions({
    queryKey: [...profileQueryKey, "resume", resumeId],
    queryFn: () => getResume({ data: { resumeId } }),
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? processingPollMs : false,
  })
}
