/**
 * Typed HTTP client for the backend API. Importing this entrypoint starts no servers or database
 * connections and reads no environment variables. The caller provides the backend origin.
 * @packageDocumentation
 */
import { z } from "zod";

import {
  listJobEntriesOutputSchema,
  matchSchema,
  type JobListEntry,
  type ListJobEntriesInput,
  type Match,
  type GetMatchInput,
} from "#packages/handjob/schema";
import {
  importUrlsOutputSchema,
  listImportsOutputSchema,
  listLatestJobsOutputSchema,
  matchJobOutputSchema,
  type ImportBatch,
  type ImportUrlsInput,
  type ImportUrlsOutput,
  type JobSummary,
  type ListImportsInput,
  type MatchJobInput,
  type MatchJobOutput,
} from "#packages/job-processing/schema";
import {
  resumeSchema,
  createResumeOutputSchema,
  deleteResumeOutputSchema,
  listResumesOutputSchema,
  type Resume,
  type GetResumeInput,
  type ResumeRef,
  type ResumeSummary,
  type CreateResumeInput,
  type CreateResumeOutput,
  type DeleteResumeOutput,
  type ListResumesInput,
} from "#packages/profile/schema";

export { getMatchInputSchema, listJobEntriesInputSchema } from "#packages/handjob/schema";
export type {
  JobListEntry,
  JobListJob,
  ListJobEntriesInput,
  Match,
  GetMatchInput,
  MatchStatus,
  Stage,
} from "#packages/handjob/schema";
export { importUrlsInputSchema, matchJobInputSchema } from "#packages/job-processing/schema";
export type {
  ImportBatch,
  ImportUrlsInput,
  ImportUrlsOutput,
  JobSummary,
  ListImportsInput,
  MatchJobInput,
  MatchJobOutput,
} from "#packages/job-processing/schema";
export {
  getResumeInputSchema,
  createResumeInputSchema,
  listResumesInputSchema,
  resumeRefSchema,
} from "#packages/profile/schema";
export type {
  GetResumeInput,
  ResumeRef,
  ResumeSummary,
  CreateResumeInput,
  CreateResumeOutput,
  DeleteResumeOutput,
  ListResumesInput,
  Resume,
} from "#packages/profile/schema";

/** Expected HTTP client failure; messages never include response bodies or submitted resumes. */
export type ApiClientError = {
  code: "invalid_input" | "not_found" | "conflict" | "not_prepared" | "incomplete" | "unavailable";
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
     * Creates a resume; resume processing continues asynchronously. Retries of one creation
     * reuse requestId and receive the first attempt's result.
     */
    createResume(
      input: CreateResumeInput,
      options: { requestId: string },
    ): Promise<ApiResult<CreateResumeOutput>>;
    /** Retrieves a resume owned by input.userId; absent, deleted and not-owned return not_found. */
    getResume(input: GetResumeInput): Promise<ApiResult<Resume>>;
    /** Lists input.userId's resumes that are not deleted, oldest first; empty for unknown users. */
    listResumes(input: ListResumesInput): Promise<ApiResult<ResumeSummary[]>>;
    /** Soft-deletes a resume; repeats succeed, absent and not-owned both return not_found. */
    deleteResume(input: ResumeRef): Promise<ApiResult<DeleteResumeOutput>>;
  };
  jobProcessing: {
    /** Temporary, for debugging: lists the 100 latest stored jobs, newest posting first. */
    listLatestJobs(): Promise<ApiResult<JobSummary[]>>;
    /**
     * Starts importing URLs into input.userId's ready resumes and returns without waiting.
     * Processing resumes require a later import. Retries reuse input.batchId; the first URLs win.
     */
    importUrls(input: ImportUrlsInput): Promise<ApiResult<ImportUrlsOutput>>;
    /** Lists input.userId's recent import batches with progress, newest first. */
    listImports(input: ListImportsInput): Promise<ApiResult<ImportBatch[]>>;
    /**
     * Matches a prepared job (its structured job stored) against input.userId's ready resumes and
     * returns once every match and match classifier result is stored, computing only missing
     * ones; may take minutes. An unprepared or unknown job returns not_prepared; when any result
     * could not be computed, incomplete: stored results are kept and a retry computes the rest.
     */
    matchJob(input: MatchJobInput): Promise<ApiResult<MatchJobOutput>>;
  };
  handjob: {
    /** Retrieves the match of input.userId's resume and a job; absent matches and not-owned resumes return not_found. */
    getMatch(input: GetMatchInput): Promise<ApiResult<Match>>;
    /**
     * Lists every job of input.userId's resume, newest posting first, including hidden/offline jobs
     * and processing matches; empty when none. Missing, deleted and not-owned resumes return not_found.
     */
    listJobEntries(input: ListJobEntriesInput): Promise<ApiResult<JobListEntry[]>>;
  };
}

/**
 * Creates a service-namespaced client; requests use POST JSON with a 30-second timeout (job
 * matching: 15 minutes) and no retries.
 */
export function createApiClient({ baseUrl }: { baseUrl: string }): ApiClient {
  async function request<T>(
    path: string,
    input: unknown,
    schema: z.ZodType<T>,
    timeoutMs = 30_000,
  ): Promise<ApiResult<T>> {
    try {
      const response = await fetch(new URL(path, baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok) {
        const errors: Partial<Record<number, ApiClientError>> = {
          400: { code: "invalid_input", message: "Invalid operation input." },
          404: { code: "not_found", message: "Not found." },
          409: { code: "conflict", message: "Resume already exists." },
          412: { code: "not_prepared", message: "Job is not prepared for matching." },
          422: { code: "incomplete", message: "Some matching results could not be computed." },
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
      createResume: (input, { requestId }) =>
        request("/profile/createResume", { requestId, input }, createResumeOutputSchema),
      getResume: (input) => request("/profile/getResume", input, resumeSchema),
      listResumes: (input) => request("/profile/listResumes", input, listResumesOutputSchema),
      deleteResume: (input) => request("/profile/deleteResume", input, deleteResumeOutputSchema),
    },
    jobProcessing: {
      listLatestJobs: () =>
        request("/job-processing/listLatestJobs", {}, listLatestJobsOutputSchema),
      importUrls: (input) => request("/job-processing/importUrls", input, importUrlsOutputSchema),
      listImports: (input) =>
        request("/job-processing/listImports", input, listImportsOutputSchema),
      matchJob: (input) =>
        request("/job-processing/matchJob", input, matchJobOutputSchema, 15 * 60_000),
    },
    handjob: {
      getMatch: (input) => request("/handjob/getMatch", input, matchSchema),
      listJobEntries: (input) =>
        request("/handjob/listJobEntries", input, listJobEntriesOutputSchema),
    },
  };
}
