import { queryOptions } from "@tanstack/react-query"
import {
  getResume,
  listResumes,
} from "#pages/dev-profile/api/profile.functions.ts"

/** How often resumes with a processing original variant are read again until it is ready. */
const processingPollMs = 2_000

/** Root key of all profile queries; invalidate it after profile mutations. */
export const profileQueryKey = ["profile"] as const

/** The development user's resumes; polled while any original variant is processing. */
export const resumesQueryOptions = queryOptions({
  queryKey: [...profileQueryKey, "resumes"],
  queryFn: () => listResumes(),
  refetchInterval: (query) =>
    query.state.data?.some((resume) => resume.original.status === "processing")
      ? processingPollMs
      : false,
})

/** One resume with its original variant's Markdown once ready; null when absent. Polled while processing. */
export function resumeQueryOptions(resumeId: string) {
  return queryOptions({
    queryKey: [...profileQueryKey, "resume", resumeId],
    queryFn: () => getResume({ data: { resumeId } }),
    refetchInterval: (query) =>
      query.state.data?.original.status === "processing"
        ? processingPollMs
        : false,
  })
}
