import { createServerFn } from "@tanstack/react-start"
import type { CreateResumeBucketInput } from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

const maxResumeBytes = 10 * 1024 * 1024

/**
 * Enforces the 10 MB resume limit (PDF or Markdown), then creates a resume bucket with its original
 * resume for the fixed development user. Retries of one creation reuse requestId.
 */
export const createResumeBucket = createServerFn({ method: "POST" })
  .validator(
    (data: Omit<CreateResumeBucketInput, "userId"> & { requestId: string }) => {
      const resume: unknown = data.source
      if (
        typeof resume === "object" &&
        resume !== null &&
        "pdfBase64" in resume &&
        typeof resume.pdfBase64 === "string" &&
        Buffer.byteLength(resume.pdfBase64, "base64") > maxResumeBytes
      ) {
        throw new Error("Resume PDF must be no larger than 10 MB.")
      }
      if (
        typeof resume === "object" &&
        resume !== null &&
        "markdown" in resume &&
        typeof resume.markdown === "string" &&
        Buffer.byteLength(resume.markdown, "utf8") > maxResumeBytes
      ) {
        throw new Error("Resume Markdown must be no larger than 10 MB.")
      }
      return data
    }
  )
  .handler(async ({ data: { requestId, ...data } }) =>
    unwrap(
      await backendApi().profile.createResumeBucket(
        { ...data, userId: profileUserId },
        { requestId }
      )
    )
  )

/** The development user's resume buckets that are not deleted, oldest first. */
export const listResumeBuckets = createServerFn({ method: "GET" }).handler(
  async () =>
    unwrap(
      await backendApi().profile.listResumeBuckets({ userId: profileUserId })
    )
)

/** One of the development user's resume buckets with its original resume; null when absent or deleted. */
export const getResumeBucket = createServerFn({ method: "GET" })
  .validator((data: { bucketId: string }) => data)
  .handler(async ({ data }) => {
    const result = await backendApi().profile.getResumeBucket({
      userId: profileUserId,
      bucketId: data.bucketId,
    })
    if (result.status === "error" && result.error.code === "not_found") {
      return null
    }
    return unwrap(result)
  })

/** Soft-deletes one of the development user's resume buckets; already deleted buckets succeed. */
export const deleteResumeBucket = createServerFn({ method: "POST" })
  .validator((data: { bucketId: string }) => data)
  .handler(async ({ data }) => {
    unwrap(
      await backendApi().profile.deleteResumeBucket({
        userId: profileUserId,
        bucketId: data.bucketId,
      })
    )
  })
