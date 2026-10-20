import { createServerFn } from "@tanstack/react-start"
import type { CreateCandidateInput } from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

const maxResumeBytes = 10 * 1024 * 1024

/** Enforces the 10 MB resume limit (PDF or Markdown), then creates a resume for the fixed development user. */
export const createResume = createServerFn({ method: "POST" })
  .validator((data: Omit<CreateCandidateInput, "userId">) => {
    const resume: unknown = data.resume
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
  })
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().profile.createCandidate({
        ...data,
        userId: profileUserId,
      })
    )
  )

/** The development user's resumes that are not deleted, oldest first. */
export const listResumes = createServerFn({ method: "GET" }).handler(async () =>
  unwrap(await backendApi().profile.listCandidates({ userId: profileUserId }))
)

/** One of the development user's resumes; null when absent or deleted. */
export const getResume = createServerFn({ method: "GET" })
  .validator((data: { candidateId: string }) => data)
  .handler(async ({ data }) => {
    const result = await backendApi().profile.getCandidate({
      userId: profileUserId,
      candidateId: data.candidateId,
    })
    if (result.status === "error" && result.error.code === "not_found") {
      return null
    }
    return unwrap(result)
  })

/** Soft-deletes one of the development user's resumes; already deleted resumes succeed. */
export const deleteResume = createServerFn({ method: "POST" })
  .validator((data: { candidateId: string }) => data)
  .handler(async ({ data }) => {
    unwrap(
      await backendApi().profile.deleteCandidate({
        userId: profileUserId,
        candidateId: data.candidateId,
      })
    )
  })
