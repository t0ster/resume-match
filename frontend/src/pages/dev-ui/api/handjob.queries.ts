import { queryOptions } from "@tanstack/react-query"
import {
  getMatch,
  listJobEntries,
  listLatestJobs,
} from "#pages/dev-ui/api/handjob.functions.ts"

/** How often a processing match is read again until it is ready or failed. */
const processingPollMs = 3_000

/** After matching starts, how often and how long a match is read until it shows as processing. */
const startPollMs = 1_000
const startWindowMs = 15_000

/** Root key of all handjob queries. */
export const handjobQueryKey = ["handjob"] as const

/** Pending job writes disable target changes until their outcome can be displayed. */
export const jobActionMutationKey = [...handjobQueryKey, "jobActions"] as const

/** The 100 latest stored jobs, newest posting first. */
export const jobsQueryOptions = queryOptions({
  queryKey: [...handjobQueryKey, "jobs"],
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
    queryKey: [...handjobQueryKey, "match", resumeId, jobId],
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

/** The user's job list. Polled while any match is processing. */
export function jobEntriesQueryOptions() {
  return queryOptions({
    queryKey: [...handjobQueryKey, "jobEntries"],
    queryFn: () => listJobEntries(),
    refetchInterval: (query) =>
      query.state.data?.some((entry) =>
        entry.matches.some((match) => match.status === "processing")
      )
        ? processingPollMs
        : false,
  })
}
