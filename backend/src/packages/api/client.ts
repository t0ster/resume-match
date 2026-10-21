/**
 * Typed HTTP client for the backend API. Importing this entrypoint starts no servers or database
 * connections and reads no environment variables. The caller provides the backend origin.
 * @packageDocumentation
 */
import { z } from "zod";

import {
  matchSchema,
  listLatestJobsOutputSchema,
  type Match,
  type GetMatchInput,
  type JobSummary,
} from "#packages/job-processing/schema";
import {
  resumeBucketSchema,
  createResumeBucketOutputSchema,
  deleteResumeBucketOutputSchema,
  listResumeBucketsOutputSchema,
  type ResumeBucket,
  type ResumeBucketRef,
  type ResumeBucketSummary,
  type CreateResumeBucketInput,
  type CreateResumeBucketOutput,
  type DeleteResumeBucketOutput,
  type ListResumeBucketsInput,
} from "#packages/profile/schema";

export { getMatchInputSchema } from "#packages/job-processing/schema";
export type { Match, GetMatchInput, JobSummary } from "#packages/job-processing/schema";
export {
  createResumeBucketInputSchema,
  listResumeBucketsInputSchema,
  resumeBucketRefSchema,
} from "#packages/profile/schema";
export type {
  ResumeBucket,
  ResumeBucketRef,
  ResumeBucketSummary,
  CreateResumeBucketInput,
  CreateResumeBucketOutput,
  DeleteResumeBucketOutput,
  ListResumeBucketsInput,
  Resume,
} from "#packages/profile/schema";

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
    /**
     * Creates a resume bucket; resume processing continues asynchronously. Retries of one creation
     * reuse requestId and receive the first attempt's result.
     */
    createResumeBucket(
      input: CreateResumeBucketInput,
      options: { requestId: string },
    ): Promise<ApiResult<CreateResumeBucketOutput>>;
    /** Retrieves a resume bucket with its original resume, only if owned by input.userId; absent and not-owned both return not_found. */
    getResumeBucket(input: ResumeBucketRef): Promise<ApiResult<ResumeBucket>>;
    /** Lists input.userId's resume buckets that are not deleted, oldest first; empty for unknown users. */
    listResumeBuckets(input: ListResumeBucketsInput): Promise<ApiResult<ResumeBucketSummary[]>>;
    /** Soft-deletes a resume bucket; repeats succeed, absent and not-owned both return not_found. */
    deleteResumeBucket(input: ResumeBucketRef): Promise<ApiResult<DeleteResumeBucketOutput>>;
  };
  jobProcessing: {
    /** Temporary, for debugging: lists the 100 latest stored jobs, newest posting first. */
    listLatestJobs(): Promise<ApiResult<JobSummary[]>>;
    /** Retrieves the match of input.userId's resume and a job; absent matches and not-owned resumes return not_found. */
    getMatch(input: GetMatchInput): Promise<ApiResult<Match>>;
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
          404: { code: "not_found", message: "Not found." },
          409: { code: "conflict", message: "Resume bucket or resume already exists." },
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
      createResumeBucket: (input, { requestId }) =>
        request(
          "/profile/createResumeBucket",
          { requestId, input },
          createResumeBucketOutputSchema,
        ),
      getResumeBucket: (input) => request("/profile/getResumeBucket", input, resumeBucketSchema),
      listResumeBuckets: (input) =>
        request("/profile/listResumeBuckets", input, listResumeBucketsOutputSchema),
      deleteResumeBucket: (input) =>
        request("/profile/deleteResumeBucket", input, deleteResumeBucketOutputSchema),
    },
    jobProcessing: {
      listLatestJobs: () =>
        request("/job-processing/listLatestJobs", {}, listLatestJobsOutputSchema),
      getMatch: (input) => request("/job-processing/getMatch", input, matchSchema),
    },
  };
}
