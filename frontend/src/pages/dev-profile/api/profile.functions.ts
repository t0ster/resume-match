import { createServerFn } from "@tanstack/react-start"
import { Schema, Struct } from "effect"
import {
  updateProfileInputSchema,
  type CreateResumeInput,
} from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

const maxResumeBytes = 10 * 1024 * 1024

/**
 * Enforces the 10 MB resume limit (PDF or Markdown), then creates a resume for the fixed development user. Retries of one creation reuse requestId.
 */
export const createResume = createServerFn({ method: "POST" })
  .validator(
    (data: Omit<CreateResumeInput, "userId"> & { requestId: string }) => {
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
      await backendApi().profile.createResume(
        { ...data, userId: profileUserId },
        { requestId }
      )
    )
  )

/** The development user's candidate facts and preferences; empty until first saved. */
export const getProfile = createServerFn({ method: "GET" }).handler(async () =>
  unwrap(await backendApi().profile.getProfile({ userId: profileUserId }))
)

/** Replaces the development user's candidate facts and preferences. */
export const updateProfile = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      updateProfileInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().profile.updateProfile({
        ...data,
        userId: profileUserId,
      })
    )
  )

/** The development user's resumes that are not deleted, oldest first. */
export const listResumes = createServerFn({ method: "GET" }).handler(async () =>
  unwrap(await backendApi().profile.listResumes({ userId: profileUserId }))
)

/** One of the development user's resumes; null when absent or deleted. */
export const getResume = createServerFn({ method: "GET" })
  .validator((data: { resumeId: string }) => data)
  .handler(async ({ data }) => {
    const result = await backendApi().profile.getResume({
      userId: profileUserId,
      resumeId: data.resumeId,
    })
    if (result.status === "error" && result.error.code === "not_found") {
      return null
    }
    return unwrap(result)
  })

/** Soft-deletes one of the development user's resumes; already deleted resumes succeed. */
export const deleteResume = createServerFn({ method: "POST" })
  .validator((data: { resumeId: string }) => data)
  .handler(async ({ data }) => {
    unwrap(
      await backendApi().profile.deleteResume({
        userId: profileUserId,
        resumeId: data.resumeId,
      })
    )
  })
