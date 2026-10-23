import { queryOptions } from "@tanstack/react-query"
import { listJobEntries, listResumes } from "#pages/app/api/app.functions.ts"

/** How often the resume listing is read again while any resume is processing. */
const resumeProcessingPollMs = 2_000

/** How often a job list is read again while any of its matches is processing. */
const matchProcessingPollMs = 3_000

/** Root key of the app page's queries. */
export const appQueryKey = ["app"] as const

/** The development user's resumes; polled while any resume is processing. */
export const resumesQueryOptions = queryOptions({
  queryKey: [...appQueryKey, "resumes"],
  queryFn: () => listResumes(),
  refetchInterval: (query) =>
    query.state.data?.some((resume) => resume.status === "processing")
      ? resumeProcessingPollMs
      : false,
})

/** A resume's job list; null when the resume is unavailable. Polled while any match is processing. */
export function jobListQueryOptions(resumeId: string) {
  return queryOptions({
    queryKey: [...appQueryKey, "jobList", resumeId],
    queryFn: () => listJobEntries({ data: { resumeId } }),
    refetchInterval: (query) =>
      query.state.data?.some((entry) => entry.match.status === "processing")
        ? matchProcessingPollMs
        : false,
  })
}
