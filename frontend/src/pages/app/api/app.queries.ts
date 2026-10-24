import { queryOptions } from "@tanstack/react-query"
import {
  getJobDetail,
  listJobItems,
  listResumes,
} from "#pages/app/api/app.functions.ts"

/** How often the resume listing is read again while any resume is processing. */
const resumeProcessingPollMs = 2_000

/** How often a job list is read again while any of its matches is processing. */
const matchProcessingPollMs = 3_000

/** Root key of the app page's queries. */
export const appQueryKey = ["app"] as const

/** Pending job writes are isolated by resume, including across page remounts. */
export const jobActionMutationKey = (resumeId: string): readonly string[] => [
  ...appQueryKey,
  "jobAction",
  resumeId,
]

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
    queryFn: () => listJobItems({ data: { resumeId } }),
    refetchInterval: (query) =>
      query.state.data?.some((item) => item.match.kind === "matching")
        ? matchProcessingPollMs
        : false,
  })
}

/** Detail cache is isolated by resume and job; processing matches are read again until settled. */
export function jobDetailQueryOptions(resumeId: string, jobId: string) {
  return queryOptions({
    queryKey: [...appQueryKey, "jobDetail", resumeId, jobId],
    queryFn: () => getJobDetail({ data: { resumeId, jobId } }),
    staleTime: 0,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.matchStatus === "processing"
        ? matchProcessingPollMs
        : false,
  })
}
