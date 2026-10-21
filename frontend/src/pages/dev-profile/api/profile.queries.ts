import { queryOptions } from "@tanstack/react-query"
import {
  getResumeBucket,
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

/** One resume bucket with its original resume's Markdown once ready; null when absent. Polled while processing. */
export function resumeBucketQueryOptions(bucketId: string) {
  return queryOptions({
    queryKey: [...profileQueryKey, "resumeBucket", bucketId],
    queryFn: () => getResumeBucket({ data: { bucketId } }),
    refetchInterval: (query) =>
      query.state.data?.original.status === "processing"
        ? processingPollMs
        : false,
  })
}
