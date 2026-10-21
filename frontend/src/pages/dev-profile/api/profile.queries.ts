import { queryOptions } from "@tanstack/react-query"
import {
  getCandidate,
  listCandidates,
} from "#pages/dev-profile/api/profile.functions.ts"

/** How often candidates with a processing resume are read again until it is ready. */
const processingPollMs = 2_000

/** Root key of all profile queries; invalidate it after profile mutations. */
export const profileQueryKey = ["profile"] as const

/** The development user's candidates; polled while any root resume is processing. */
export const candidatesQueryOptions = queryOptions({
  queryKey: [...profileQueryKey, "candidates"],
  queryFn: () => listCandidates(),
  refetchInterval: (query) =>
    query.state.data?.some(
      (candidate) => candidate.resume.status === "processing"
    )
      ? processingPollMs
      : false,
})

/** One candidate with its root resume's Markdown once ready; null when absent. Polled while processing. */
export function candidateQueryOptions(candidateId: string) {
  return queryOptions({
    queryKey: [...profileQueryKey, "candidate", candidateId],
    queryFn: () => getCandidate({ data: { candidateId } }),
    refetchInterval: (query) =>
      query.state.data?.resume.status === "processing"
        ? processingPollMs
        : false,
  })
}
