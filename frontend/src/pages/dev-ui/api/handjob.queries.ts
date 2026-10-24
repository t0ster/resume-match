import { queryOptions } from "@tanstack/react-query"
import {
  getMatch,
  listJobEntries,
  listLatestJobs,
} from "#pages/dev-ui/api/handjob.functions.ts"

/** How often a processing match is read again until it is ready or failed. */
const processingPollMs = 3_000

/** Root key of all handjob queries. */
export const handjobQueryKey = ["handjob"] as const

/** The 100 latest stored jobs, newest posting first. */
export const jobsQueryOptions = queryOptions({
  queryKey: [...handjobQueryKey, "jobs"],
  queryFn: () => listLatestJobs(),
  staleTime: 60_000,
})

/** A resume–job match; null until first matched. Polled while processing. */
export function matchQueryOptions(resumeId: string, jobId: string) {
  return queryOptions({
    queryKey: [...handjobQueryKey, "match", resumeId, jobId],
    queryFn: () => getMatch({ data: { resumeId, jobId } }),
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? processingPollMs : false,
  })
}

/** A resume's job list. Polled while any match is processing. */
export function jobEntriesQueryOptions(resumeId: string) {
  return queryOptions({
    queryKey: [...handjobQueryKey, "jobEntries", resumeId],
    queryFn: () => listJobEntries({ data: { resumeId } }),
    refetchInterval: (query) =>
      query.state.data?.some((entry) => entry.match.status === "processing")
        ? processingPollMs
        : false,
  })
}
