import { queryOptions } from "@tanstack/react-query"
import {
  getResume,
  listResumeBuckets,
} from "#pages/dev-profile/api/profile.functions.ts"

/** How often resume buckets with a processing original resume are read again until it is ready. */
const processingPollMs = 2_000

/** Root key of all profile queries; invalidate it after profile mutations. */
export const profileQueryKey = ["profile"] as const

/** The development user's resume buckets; polled while any original resume is processing. */
export const resumeBucketsQueryOptions = queryOptions({
  queryKey: [...profileQueryKey, "resumeBuckets"],
  queryFn: () => listResumeBuckets(),
  refetchInterval: (query) =>
    query.state.data?.some((bucket) => bucket.original.status === "processing")
      ? processingPollMs
      : false,
})

/** One resume with its content once ready; null when absent. Polled while processing. */
export function resumeQueryOptions(resumeId: string) {
  return queryOptions({
    queryKey: [...profileQueryKey, "resume", resumeId],
    queryFn: () => getResume({ data: { resumeId } }),
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? processingPollMs : false,
  })
}
