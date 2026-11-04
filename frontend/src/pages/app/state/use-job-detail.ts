import { useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { jobListQueryKey, jobQueryOptions } from "#pages/app/api/app.queries.ts"
import type { JobDetail } from "#pages/app/model/types.ts"
import type { ReadFailure } from "./use-job-list"

/** One selected job's detail; a refresh failure may retain only that same job's last good read. */
export type JobDetailState =
  | { kind: "loading" }
  | { kind: "failed"; failure: ReadFailure }
  | { kind: "unavailable" }
  | {
      kind: "loaded"
      detail: JobDetail
      refreshFailure: ReadFailure | undefined
    }

/** Polls the open detail and refreshes the job lists after the inspected match settles. */
export function useJobDetail(
  jobId: string,
  resumeId: string | undefined
): JobDetailState {
  const queryClient = useQueryClient()
  const query = useQuery({
    ...jobQueryOptions(jobId, resumeId),
    select: (read) => read?.detail ?? null,
  })
  const detail = query.data
  useEffect(() => {
    if (detail && detail.matchStatus !== "processing") {
      void queryClient.invalidateQueries({ queryKey: jobListQueryKey })
    }
  }, [detail, queryClient])

  const failure = query.isError
    ? { message: query.error.message, retry: () => void query.refetch() }
    : undefined
  if (detail === null)
    return failure ? { kind: "failed", failure } : { kind: "unavailable" }
  if (detail) return { kind: "loaded", detail, refreshFailure: failure }
  if (failure) return { kind: "failed", failure }
  return { kind: "loading" }
}
