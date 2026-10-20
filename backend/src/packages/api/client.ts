/**
 * Typed HTTP client for the backend API. Importing this entrypoint starts no servers or database
 * connections and reads no environment variables. The caller provides the backend origin.
 * @packageDocumentation
 */
import { z } from "zod";

import {
  candidateSchema,
  createCandidateOutputSchema,
  type Candidate,
  type CreateCandidateInput,
  type CreateCandidateOutput,
  type GetCandidateInput,
} from "@repo/backend/profile/schema";

export { createCandidateInputSchema, getCandidateInputSchema } from "@repo/backend/profile/schema";
export type {
  Candidate,
  CreateCandidateInput,
  CreateCandidateOutput,
  GetCandidateInput,
} from "@repo/backend/profile/schema";

/** Expected HTTP client failure; messages never include response bodies or submitted resumes. */
export type ApiClientError = {
  code: "invalid_input" | "not_found" | "conflict" | "unavailable";
  message: string;
};

/** Success or an expected HTTP, transport, or response-decoding failure. */
export type ApiResult<T> =
  | { status: "success"; data: T }
  | { status: "error"; error: ApiClientError };

/** Backend operations grouped by their owning service, not by HTTP resources. */
export interface ApiClient {
  profile: {
    /** Uses metadata.id as the stable creation identity; processing continues asynchronously. */
    createCandidate(input: CreateCandidateInput): Promise<ApiResult<CreateCandidateOutput>>;
    /** Retrieves only candidates owned by input.userId; absent and not-owned both return not_found. */
    getCandidate(input: GetCandidateInput): Promise<ApiResult<Candidate>>;
  };
}

/** Creates a service-namespaced client; requests use POST JSON with a 30-second timeout and no retries. */
export function createApiClient({ baseUrl }: { baseUrl: string }): ApiClient {
  async function request<T>(
    path: string,
    input: unknown,
    schema: z.ZodType<T>,
  ): Promise<ApiResult<T>> {
    try {
      const response = await fetch(new URL(path, baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(30_000),
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok) {
        const errors: Partial<Record<number, ApiClientError>> = {
          400: { code: "invalid_input", message: "Invalid operation input." },
          404: { code: "not_found", message: "Candidate not found." },
          409: { code: "conflict", message: "Candidate already exists." },
        };
        return {
          status: "error",
          error: errors[response.status] ?? {
            code: "unavailable",
            message: "Backend API request failed.",
          },
        };
      }
      const body: unknown = await response.json();
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        return {
          status: "error",
          error: { code: "unavailable", message: "Backend API returned an unexpected response." },
        };
      }
      return { status: "success", data: parsed.data };
    } catch {
      return {
        status: "error",
        error: { code: "unavailable", message: "Backend API request failed." },
      };
    }
  }

  return {
    profile: {
      createCandidate: (input) =>
        request("/profile/createCandidate", input, createCandidateOutputSchema),
      getCandidate: (input) => request("/profile/getCandidate", input, candidateSchema),
    },
  };
}
