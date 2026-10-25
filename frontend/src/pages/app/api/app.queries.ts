import { queryOptions } from "@tanstack/react-query"
import {
  getJobDetail,
  listJobItems,
  listResumes,
  listLabels,
} from "#pages/app/api/app.functions.ts"

/** How often the resume listing is read again while any resume is processing. */
const resumeProcessingPollMs = 2_000

/** How often a job list is read again while any of its matches is processing. */
const matchProcessingPollMs = 3_000

/** Root key of the app page's queries. */
export const appQueryKey = ["app"] as const

/** The profile's labels; independent of resume scope, including when no resumes exist. */
export const labelsQueryOptions = queryOptions({
  queryKey: [...appQueryKey, "labels"],
  queryFn: () => listLabels(),
  retry: false,
})

/** Pending job writes; triage is shared by all resumes, so one key covers the job list. */
export const jobActionMutationKey: readonly string[] = [
  ...appQueryKey,
  "jobAction",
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

/** The user's job list with every resume's matches. Polled while any match is processing. */
export const jobListQueryOptions = queryOptions({
  queryKey: [...appQueryKey, "jobList"],
  queryFn: () => listJobItems(),
  refetchInterval: (query) =>
    query.state.data?.some((item) =>
      item.matches.some(({ match }) => match.kind === "matching")
    )
      ? matchProcessingPollMs
      : false,
})

/**
 * Detail cache is isolated by job and inspected resume (none when undefined); processing
 * matches are read again until settled.
 */
export function jobDetailQueryOptions(
  jobId: string,
  resumeId: string | undefined
) {
  return queryOptions({
    queryKey: [...appQueryKey, "jobDetail", jobId, resumeId ?? null],
    queryFn: () => getJobDetail({ data: { jobId, resumeId } }),
    staleTime: 0,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.matchStatus === "processing"
        ? matchProcessingPollMs
        : false,
  })
}
