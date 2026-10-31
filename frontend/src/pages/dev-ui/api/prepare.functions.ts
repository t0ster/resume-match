import { createServerFn } from "@tanstack/react-start"
import { Schema } from "effect"
import { prepareJobInputSchema } from "@repo/backend/job-processing/schema"
import { callBackend } from "#lib/backend-api"

/**
 * Starts preparing the job at a URL, without a user or matching. Retries of one submission
 * reuse requestId.
 */
export const prepareJob = createServerFn({ method: "POST" })
  .validator((data: { requestId: string; url: string }) =>
    Schema.decodeUnknownSync(prepareJobInputSchema)(data)
  )
  .handler(async ({ data }) =>
    callBackend((api) => api.jobProcessing.prepareJob({ payload: data }))
  )
