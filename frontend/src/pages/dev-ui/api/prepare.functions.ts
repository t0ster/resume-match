import { createServerFn } from "@tanstack/react-start"
import { Schema } from "effect"
import { prepareJobInputSchema } from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"

/**
 * Starts preparing the job at a URL, without a user or matching. Retries of one submission
 * reuse requestId; its result is read by the same ID.
 */
export const prepareJob = createServerFn({ method: "POST" })
  .validator((data: { requestId: string; url: string }) => ({
    requestId: data.requestId,
    ...Schema.decodeUnknownSync(prepareJobInputSchema)({ url: data.url }),
  }))
  .handler(async ({ data: { requestId, ...input } }) =>
    unwrap(await backendApi().jobProcessing.prepareJob(input, { requestId }))
  )

/** The result of the preparation started with requestId: pending, ready or failed. */
export const getPrepareJobResult = createServerFn({ method: "GET" })
  .validator((data: { requestId: string }) => data)
  .handler(async ({ data }) =>
    unwrap(await backendApi().jobProcessing.getPrepareJobResult(data))
  )

/** A stored job with its structured job and job classifier results so far. */
export const getJobPreparation = createServerFn({ method: "GET" })
  .validator((data: { jobId: string }) => data)
  .handler(async ({ data }) =>
    unwrap(await backendApi().jobProcessing.getJobPreparation(data))
  )
