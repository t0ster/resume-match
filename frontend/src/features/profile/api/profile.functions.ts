import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import {
  createApiClient,
  createCandidateInputSchema,
  type ApiClientError,
  type ApiResult,
} from "backend/api/client"

/** Expected profile API failures, expressed using frontend resume terminology. */
export type ProfileApiError = ApiClientError

// Only referenced by server handlers; user identity is never accepted from browser input.
const profileUserId = "dev-user"

function withResumeErrors<T>(result: ApiResult<T>): ApiResult<T> {
  if (result.status === "success") return result
  const messages: Record<ApiClientError["code"], string> = {
    invalid_input: "Check your resume and work preferences.",
    not_found: "Resume not found.",
    conflict: "A resume with this ID already exists.",
    unavailable: "The profile service is unavailable. Please try again.",
  }
  return {
    status: "error",
    error: { code: result.error.code, message: messages[result.error.code] },
  }
}

/**
 * Creates a resume for dev-user. FormData fields: resume (PDF), resumeId, country,
 * repeated workArrangement. Reuse the same resumeId when retrying.
 */
export const createResume = createServerFn({ method: "POST" })
  .validator(z.instanceof(FormData))
  .handler(async ({ data }): Promise<ApiResult<{ resumeId: string }>> => {
    const file = data.get("resume")
    const resumeId = data.get("resumeId")
    if (
      !(file instanceof File) ||
      file.size === 0 ||
      file.size > 10 * 1024 * 1024 ||
      !file.name.toLowerCase().endsWith(".pdf") ||
      (file.type !== "" && file.type !== "application/pdf") ||
      typeof resumeId !== "string" ||
      !resumeId.trim()
    ) {
      return {
        status: "error",
        error: {
          code: "invalid_input",
          message: "Provide a PDF up to 10 MB and a nonempty resume ID.",
        },
      }
    }

    let pdfBase64: string
    try {
      const bytes = Buffer.from(await file.arrayBuffer())
      if (bytes.subarray(0, 5).toString() !== "%PDF-") {
        return {
          status: "error",
          error: {
            code: "invalid_input",
            message:
              "This file could not be recognized as a PDF. Please choose another file.",
          },
        }
      }
      pdfBase64 = bytes.toString("base64")
    } catch {
      return {
        status: "error",
        error: {
          code: "invalid_input",
          message: "The resume PDF could not be read. Please choose it again.",
        },
      }
    }
    const input = createCandidateInputSchema.safeParse({
      userId: profileUserId,
      metadata: {
        id: resumeId,
        country: data.get("country") || undefined,
        locationTypes: data.getAll("workArrangement"),
      },
      resume: { pdfBase64 },
    })
    if (!input.success) {
      return {
        status: "error",
        error: {
          code: "invalid_input",
          message: "Check your resume and work preferences.",
        },
      }
    }
    const api = createApiClient({
      baseUrl: process.env.BACKEND_API_URL ?? "http://127.0.0.1:47382",
    })
    const result = withResumeErrors(
      await api.profile.createCandidate(input.data)
    )
    return result.status === "success"
      ? { status: "success", data: { resumeId: result.data.candidateId } }
      : result
  })

/** Retrieves a processing or ready resume for dev-user; the browser cannot override user identity. */
export const getResume = createServerFn({ method: "GET" })
  .validator(z.object({ resumeId: z.string().min(1) }))
  .handler(async ({ data }) => {
    const api = createApiClient({
      baseUrl: process.env.BACKEND_API_URL ?? "http://127.0.0.1:47382",
    })
    return withResumeErrors(
      await api.profile.getCandidate({
        userId: profileUserId,
        candidateId: data.resumeId,
      })
    )
  })
