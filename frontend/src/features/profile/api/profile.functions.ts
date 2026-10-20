import { createServerFn } from "@tanstack/react-start"
import {
  createApiClient,
  type CreateCandidateInput,
  type GetCandidateInput,
} from "@repo/backend/api/client"
import { profileUserId } from "#features/profile/lib/profile-user"

/** Enforces the 10 MB resume limit (PDF or Markdown), then forwards creation with the fixed development user. */
export const createResume = createServerFn({ method: "POST" })
  .validator((data: Omit<CreateCandidateInput, "userId">) => {
    const resume: unknown = data.resume
    if (
      typeof resume === "object" &&
      resume !== null &&
      "pdfBase64" in resume &&
      typeof resume.pdfBase64 === "string" &&
      Buffer.byteLength(resume.pdfBase64, "base64") > 10 * 1024 * 1024
    ) {
      throw new Error("Resume PDF must be no larger than 10 MB.")
    }
    if (
      typeof resume === "object" &&
      resume !== null &&
      "markdown" in resume &&
      typeof resume.markdown === "string" &&
      Buffer.byteLength(resume.markdown, "utf8") > 10 * 1024 * 1024
    ) {
      throw new Error("Resume Markdown must be no larger than 10 MB.")
    }
    return data
  })
  .handler(async ({ data }) => {
    const api = createApiClient({
      baseUrl: process.env.BACKEND_API_URL ?? "http://127.0.0.1:47382",
    })
    return api.profile.createCandidate({ ...data, userId: profileUserId })
  })

/** Forwards candidate lookup to the backend API with the fixed development user. */
export const getResume = createServerFn({ method: "GET" })
  .validator((data: Omit<GetCandidateInput, "userId">) => data)
  .handler(async ({ data }) => {
    const api = createApiClient({
      baseUrl: process.env.BACKEND_API_URL ?? "http://127.0.0.1:47382",
    })
    return api.profile.getCandidate({ ...data, userId: profileUserId })
  })
