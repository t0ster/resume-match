import { queryOptions } from "@tanstack/react-query"
import {
  getResume,
  listResumes,
} from "#pages/dev-profile/api/profile.functions.ts"

/** How often processing resumes are read again until they are ready. */
const processingPollMs = 2_000

/** Root key of all profile queries; invalidate it after profile mutations. */
export const profileQueryKey = ["profile"] as const

/** The development user's resumes; polled while any resume is processing. */
export const resumesQueryOptions = queryOptions({
  queryKey: [...profileQueryKey, "resumes"],
  queryFn: () => listResumes(),
  refetchInterval: (query) =>
    query.state.data?.some((resume) => resume.status === "processing")
      ? processingPollMs
      : false,
})

/** One resume with its Markdown once ready; null when absent. Polled while processing. */
export function resumeQueryOptions(candidateId: string) {
  return queryOptions({
    queryKey: [...profileQueryKey, "resume", candidateId],
    queryFn: () => getResume({ data: { candidateId } }),
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? processingPollMs : false,
  })
}
