import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query"
import type {
  JobListCursor,
  JobListEntry,
} from "@repo/backend/job-search/schema"
import {
  getJob,
  getMatch,
  listJobEntries,
  listLatestJobs,
} from "#pages/dev-ui/api/jobs.functions.ts"

/** How often a processing match, or a job list while matches may appear, is read again. */
export const processingPollMs = 3_000

/** After matching starts, how often and how long a match is read until it shows as processing. */
const startPollMs = 1_000
const startWindowMs = 15_000

/** Root key of all dev UI queries. */
export const devUiQueryKey = ["devUi"] as const

/** Pending job writes disable target changes until their outcome can be displayed. */
export const jobActionMutationKey = [...devUiQueryKey, "jobActions"] as const

/** The 100 latest stored jobs, newest posting first. */
export const jobsQueryOptions = queryOptions({
  queryKey: [...devUiQueryKey, "jobs"],
  queryFn: () => listLatestJobs(),
  staleTime: 60_000,
})

/**
 * A match, possibly processing or failed without assessments; null when absent or inaccessible.
 * Polled while processing, and briefly after matchStartedAt (epoch ms) since matching starts
 * asynchronously.
 */
export function matchQueryOptions(
  resumeId: string,
  jobId: string,
  matchStartedAt?: number
) {
  return queryOptions({
    queryKey: [...devUiQueryKey, "match", resumeId, jobId],
    queryFn: () => getMatch({ data: { resumeId, jobId } }),
    refetchInterval: (query) =>
      query.state.data?.status === "processing"
        ? processingPollMs
        : matchStartedAt !== undefined &&
            Date.now() - matchStartedAt < startWindowMs
          ? startPollMs
          : false,
  })
}

/** Pages of the user's whole job list; `JobEntriesPanel` polls it while matches may appear. */
export function jobEntriesQueryOptions() {
  return infiniteQueryOptions({
    queryKey: [...devUiQueryKey, "jobEntries"],
    queryFn: ({ pageParam }) =>
      listJobEntries({
        data: pageParam === undefined ? {} : { cursor: pageParam },
      }),
    initialPageParam: undefined as JobListCursor | undefined,
    getNextPageParam: (page) => page.next ?? undefined,
  })
}

/** One job of the user's job list; null when not in it. */
export function jobQueryOptions(jobId: JobListEntry["job"]["id"]) {
  return queryOptions({
    queryKey: [...devUiQueryKey, "job", jobId],
    queryFn: () => getJob({ data: { jobId } }),
  })
}
