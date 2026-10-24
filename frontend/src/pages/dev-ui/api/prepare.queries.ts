import { queryOptions } from "@tanstack/react-query"
import {
  getJobPreparation,
  getPrepareJobResult,
} from "#pages/dev-ui/api/prepare.functions.ts"

/** How often a pending preparation is read again until it is ready or failed. */
const pendingPollMs = 2_000

/** A preparation request's result. Polled while pending. */
export function prepareJobResultQueryOptions(requestId: string) {
  return queryOptions({
    queryKey: ["prepareJob", requestId],
    queryFn: () => getPrepareJobResult({ data: { requestId } }),
    refetchInterval: (query) =>
      query.state.data?.status === "pending" ? pendingPollMs : false,
  })
}

/** A stored job's preparation: its structured job and job classifier results. */
export function jobPreparationQueryOptions(jobId: string) {
  return queryOptions({
    queryKey: ["jobPreparation", jobId],
    queryFn: () => getJobPreparation({ data: { jobId } }),
  })
}
