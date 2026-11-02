import { createServerFn } from "@tanstack/react-start"
import { Effect, Schema, Struct } from "effect"
import {
  createResumeInputSchema,
  renameResumeInputSchema,
  resumeRefSchema,
  updateProfileInputSchema,
  type Profile,
} from "@repo/backend/profile/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

const maxResumeBytes = 10 * 1024 * 1024

/** One of the development user's resumes, chosen by the browser. */
const resumeRefInput = Schema.toStandardSchemaV1(
  resumeRefSchema.mapFields(Struct.omit(["userId"]))
)

/** A resume creation without its user, which the server supplies. */
const createResumeInput = createResumeInputSchema.mapFields(
  Struct.omit(["userId"])
)

/** A user's profile before its first write. */
const emptyProfile: Profile = {
  country: null,
  employmentTypes: [],
  locationTypes: [],
  languages: {},
}

/**
 * Enforces the 10 MB resume limit (PDF or Markdown), then creates a resume for the fixed development user. Retries of one creation reuse requestId.
 */
export const createResume = createServerFn({ method: "POST" })
  .validator((data: typeof createResumeInput.Encoded) => {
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
    return Schema.decodeUnknownSync(createResumeInput)(data)
  })
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.profile.createResume({ payload: { ...data, userId: profileUserId } })
    )
  )

/** The development user's candidate facts and preferences; empty until first saved. */
export const getProfile = createServerFn({ method: "GET" }).handler(async () =>
  callBackend((api) =>
    api.profile
      .getProfile({ payload: { userId: profileUserId } })
      .pipe(
        Effect.catchTag("ProfileNotFound", () => Effect.succeed(emptyProfile))
      )
  )
)

/** Replaces the development user's candidate facts and preferences. */
export const updateProfile = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      updateProfileInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.profile.updateProfile({ payload: { ...data, userId: profileUserId } })
    )
  )

/** The development user's resumes that are not deleted, oldest first. */
export const listResumes = createServerFn({ method: "GET" }).handler(async () =>
  callBackend((api) =>
    api.profile.listResumes({ payload: { userId: profileUserId } })
  )
)

/** One of the development user's resumes; null when absent or deleted. */
export const getResume = createServerFn({ method: "GET" })
  .validator(resumeRefInput)
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.profile
        .getResume({
          payload: { userId: profileUserId, resumeId: data.resumeId },
        })
        .pipe(Effect.catchTag("ResumeNotFound", () => Effect.succeed(null)))
    )
  )

/** Soft-deletes one of the development user's resumes; already deleted resumes succeed. */
export const deleteResume = createServerFn({ method: "POST" })
  .validator(resumeRefInput)
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.profile.deleteResume({
        payload: { userId: profileUserId, resumeId: data.resumeId },
      })
    )
  )

/** Changes only the display title of the development user's nondeleted resume. */
export const renameResume = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      renameResumeInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.profile.renameResume({ payload: { ...data, userId: profileUserId } })
    )
  )
