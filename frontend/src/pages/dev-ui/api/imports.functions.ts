import { createServerFn } from "@tanstack/react-start"
import { Schema, Struct } from "effect"
import { importUrlsInputSchema } from "@repo/backend/job-processing/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/**
 * Starts importing job URLs into the development user's ready resumes. Retries of one
 * submission reuse batchId.
 */
export const importUrls = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      importUrlsInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobProcessing.importUrls({
        payload: {
          ...data,
          userId: profileUserId,
        },
      })
    )
  )

/** The development user's recent import batches with progress, newest first. */
export const listImports = createServerFn({ method: "GET" }).handler(async () =>
  callBackend((api) =>
    api.jobProcessing.listImports({ payload: { userId: profileUserId } })
  )
)
