import { createServerFn } from "@tanstack/react-start"
import { Schema } from "effect"
import { prepareJobInputSchema } from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"

/**
 * Starts preparing the job at a URL, without a user or matching. Retries of one submission
 * reuse requestId.
 */
export const prepareJob = createServerFn({ method: "POST" })
  .validator((data: { requestId: string; url: string }) => ({
    requestId: data.requestId,
    ...Schema.decodeUnknownSync(prepareJobInputSchema)({ url: data.url }),
  }))
  .handler(async ({ data: { requestId, ...input } }) =>
    unwrap(await backendApi().jobProcessing.prepareJob(input, { requestId }))
  )
