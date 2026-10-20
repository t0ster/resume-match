import { queryOptions } from "@tanstack/react-query"
import { getFit, listJobs } from "#features/handjob/api/handjob.functions"

/** How often a processing fit is read again until it is ready. */
const processingPollMs = 3_000

/** Root key of all handjob queries. */
export const handjobQueryKey = ["handjob"] as const

/** Every stored job, newest posting first. */
export const jobsQueryOptions = queryOptions({
  queryKey: [...handjobQueryKey, "jobs"],
  queryFn: () => listJobs(),
  staleTime: 60_000,
})

/** A resume–job fit; null until first matched. Polled while processing. */
export function fitQueryOptions(candidateId: string, jobId: string) {
  return queryOptions({
    queryKey: [...handjobQueryKey, "fit", candidateId, jobId],
    queryFn: () => getFit({ data: { candidateId, jobId } }),
    refetchInterval: (query) =>
      query.state.data?.matchStatus === "processing" ? processingPollMs : false,
  })
}
