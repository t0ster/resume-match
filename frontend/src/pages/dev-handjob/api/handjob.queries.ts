import { queryOptions } from "@tanstack/react-query"
import {
  getMatch,
  listLatestJobs,
} from "#pages/dev-handjob/api/handjob.functions.ts"

/** How often a processing match is read again until it is ready. */
const processingPollMs = 3_000

/** Root key of all handjob queries. */
export const handjobQueryKey = ["handjob"] as const

/** The 100 latest stored jobs, newest posting first. */
export const jobsQueryOptions = queryOptions({
  queryKey: [...handjobQueryKey, "jobs"],
  queryFn: () => listLatestJobs(),
  staleTime: 60_000,
})

/** A resume variant–job match; null until first matched. Polled while processing. */
export function matchQueryOptions(variantId: string, jobId: string) {
  return queryOptions({
    queryKey: [...handjobQueryKey, "match", variantId, jobId],
    queryFn: () => getMatch({ data: { variantId, jobId } }),
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? processingPollMs : false,
  })
}
