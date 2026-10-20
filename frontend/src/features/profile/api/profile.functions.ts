import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

const resumeMetadataSchema = z.object({
  id: z.string(),
  country: z.string().optional(),
  employmentTypes: z.array(z.string()).optional(),
  locationTypes: z.array(z.string()).optional(),
  languages: z.record(z.string(), z.string()).optional(),
})
const structuredResumeSchema = z.object({
  metadata: resumeMetadataSchema,
  lines: z.array(z.object({ id: z.string(), text: z.string() })),
  roles: z.array(
    z.object({
      titleLineId: z.string(),
      dateLineId: z.string(),
      startDate: z.string(),
      endDate: z.string().nullable(),
      datePrecision: z.enum(["year", "month"]),
    })
  ),
})
const resumeSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("processing"), metadata: resumeMetadataSchema }),
  z.object({
    status: z.literal("ready"),
    metadata: resumeMetadataSchema,
    markdown: z.string(),
    structured: structuredResumeSchema,
  }),
])

/** Expected profile API failures, safe to display without exposing backend responses or resumes. */
export type ProfileApiError = {
  code: "invalid_input" | "not_found" | "conflict" | "unavailable"
  message: string
}

type ProfileApiResult<T> =
  { status: "success"; data: T } | { status: "error"; error: ProfileApiError }

// Only referenced by server handlers; user identity is never accepted from browser input.
const profileUserId = "dev-user"

async function callProfileApi<T>(
  operation: "createCandidate" | "getCandidate",
  input: unknown,
  schema: z.ZodType<T>
): Promise<ProfileApiResult<T>> {
  try {
    const url = new URL(
      `/profile/${operation}`,
      process.env.BACKEND_API_URL ?? "http://127.0.0.1:47382"
    )
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
      redirect: "error",
    })
    if (!response.ok) {
      const errors: Partial<Record<number, ProfileApiError>> = {
        400: {
          code: "invalid_input",
          message: "Check your resume and work preferences.",
        },
        404: { code: "not_found", message: "Resume not found." },
        409: {
          code: "conflict",
          message: "A resume with this ID already exists.",
        },
      }
      return {
        status: "error",
        error: errors[response.status] ?? {
          code: "unavailable",
          message: "The profile service is unavailable. Please try again.",
        },
      }
    }
    const body: unknown = await response.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return {
        status: "error",
        error: {
          code: "unavailable",
          message: "The profile service returned an unexpected response.",
        },
      }
    }
    return { status: "success", data: parsed.data }
  } catch {
    return {
      status: "error",
      error: {
        code: "unavailable",
        message: "The profile service is unavailable. Please try again.",
      },
    }
  }
}

/**
 * Creates a resume for dev-user. FormData fields: resume (PDF), resumeId, country,
 * repeated workArrangement. Reuse the same resumeId when retrying.
 */
export const createResume = createServerFn({ method: "POST" })
  .validator(z.instanceof(FormData))
  .handler(
    async ({ data }): Promise<ProfileApiResult<{ resumeId: string }>> => {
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
            message:
              "The resume PDF could not be read. Please choose it again.",
          },
        }
      }
      const result = await callProfileApi(
        "createCandidate",
        {
          userId: profileUserId,
          metadata: {
            id: resumeId,
            country: data.get("country") || undefined,
            locationTypes: data.getAll("workArrangement"),
          },
          resume: { pdfBase64 },
        },
        z.object({ candidateId: z.string() })
      )
      return result.status === "success"
        ? { status: "success", data: { resumeId: result.data.candidateId } }
        : result
    }
  )

/** Retrieves a processing or ready resume for dev-user; the browser cannot override user identity. */
export const getResume = createServerFn({ method: "GET" })
  .validator(z.object({ resumeId: z.string().min(1) }))
  .handler(async ({ data }) =>
    callProfileApi(
      "getCandidate",
      { userId: profileUserId, candidateId: data.resumeId },
      resumeSchema
    )
  )
