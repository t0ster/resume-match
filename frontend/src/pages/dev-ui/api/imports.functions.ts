import { createServerFn } from "@tanstack/react-start"
import { importUrlsInputSchema } from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/**
 * Starts importing job URLs into the development user's ready resumes. Retries of one
 * submission reuse batchId.
 */
export const importUrls = createServerFn({ method: "POST" })
  .validator((data: { batchId: string; urls: Array<string> }) =>
    importUrlsInputSchema.omit({ userId: true }).parse(data)
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().jobProcessing.importUrls({
        ...data,
        userId: profileUserId,
      })
    )
  )

/** The development user's recent import batches with progress, newest first. */
export const listImports = createServerFn({ method: "GET" }).handler(async () =>
  unwrap(
    await backendApi().jobProcessing.listImports({ userId: profileUserId })
  )
)
