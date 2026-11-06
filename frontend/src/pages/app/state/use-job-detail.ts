import { useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  jobListQueryKey,
  jobMatchQueryOptions,
  jobQueryOptions,
} from "#pages/app/api/app.queries.ts"
import { toMatchDetail } from "#pages/app/api/job-detail.mappers.ts"
import type { JobDetailFacts, MatchDetail } from "#pages/app/model/types.ts"
import type { ReadFailure } from "./use-job-list"

/** One read's state; a refresh failure may retain only that same read's last good data. */
type ReadState<T> =
  | { kind: "loading" }
  | { kind: "failed"; failure: ReadFailure }
  | { kind: "loaded"; detail: T; refreshFailure: ReadFailure | undefined }

/** The selected job's facts, read once per job whichever version is inspected. */
export type JobDetailState = ReadState<JobDetailFacts> | { kind: "unavailable" }

/** The inspected version's match; changing the version reloads only this. */
export type MatchDetailState = ReadState<MatchDetail>

const failureOf = (query: {
  isError: boolean
  error: Error | null
  refetch: () => unknown
}): ReadFailure | undefined =>
  query.isError
    ? { message: query.error?.message ?? "", retry: () => void query.refetch() }
    : undefined

/**
 * The open job's facts and the inspected version's match, as separate reads; polls the match and
 * refreshes the job lists after it settles.
 */
export function useJobDetail(
  jobId: string,
  resumeVersionId: string | undefined
): { job: JobDetailState; match: MatchDetailState } {
  const queryClient = useQueryClient()
  const jobQuery = useQuery({
    ...jobQueryOptions(jobId),
    select: (read) => read?.detail ?? null,
  })
  const matchQuery = useQuery({
    ...jobMatchQueryOptions(jobId, resumeVersionId ?? ""),
    enabled: resumeVersionId !== undefined,
  })
  const match = matchQuery.data
  useEffect(() => {
    if (match && match.assessmentStatus !== "processing") {
      void queryClient.invalidateQueries({ queryKey: jobListQueryKey })
    }
  }, [match, queryClient])

  const facts = jobQuery.data
  const jobFailure = failureOf(jobQuery)
  const job: JobDetailState =
    facts === null
      ? jobFailure
        ? { kind: "failed", failure: jobFailure }
        : { kind: "unavailable" }
      : facts
        ? { kind: "loaded", detail: facts, refreshFailure: jobFailure }
        : jobFailure
          ? { kind: "failed", failure: jobFailure }
          : { kind: "loading" }

  const matchFailure = failureOf(matchQuery)
  // Criterion order comes from the job read; the match waits for it.
  const matchState: MatchDetailState =
    resumeVersionId === undefined
      ? facts
        ? {
            kind: "loaded",
            detail: toMatchDetail(null, null),
            refreshFailure: undefined,
          }
        : { kind: "loading" }
      : facts && match !== undefined
        ? {
            kind: "loaded",
            detail: toMatchDetail(facts.criterionIds, match),
            refreshFailure: matchFailure,
          }
        : matchFailure
          ? { kind: "failed", failure: matchFailure }
          : { kind: "loading" }
  return { job, match: matchState }
}
