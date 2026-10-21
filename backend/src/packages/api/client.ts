/**
 * Typed HTTP client for the backend API. Importing this entrypoint starts no servers or database
 * connections and reads no environment variables. The caller provides the backend origin.
 * @packageDocumentation
 */
import { z } from "zod";

import {
  crawlStatusSchema,
  startCrawlOutputSchema,
  type CrawlStatus,
  type GetCrawlStatusInput,
  type StartCrawlInput,
  type StartCrawlOutput,
} from "#packages/crawler/schema";
import {
  matchSchema,
  listJobsOutputSchema,
  matchJobOutputSchema,
  type Match,
  type GetMatchInput,
  type JobSummary,
  type MatchJobInput,
  type MatchJobOutput,
} from "#packages/job-processing/schema";
import {
  candidateSchema,
  createCandidateOutputSchema,
  deleteCandidateOutputSchema,
  listCandidatesOutputSchema,
  type Candidate,
  type CandidateSummary,
  type CreateCandidateInput,
  type CreateCandidateOutput,
  type DeleteCandidateInput,
  type DeleteCandidateOutput,
  type GetCandidateInput,
  type ListCandidatesInput,
} from "#packages/profile/schema";

export { getCrawlStatusInputSchema, startCrawlInputSchema } from "#packages/crawler/schema";
export type {
  CrawlJobResult,
  CrawlProgress,
  CrawlStatus,
  GetCrawlStatusInput,
  StartCrawlInput,
  StartCrawlOutput,
} from "#packages/crawler/schema";
export { getMatchInputSchema, matchJobInputSchema } from "#packages/job-processing/schema";
export type {
  Match,
  GetMatchInput,
  JobSummary,
  MatchJobInput,
  MatchJobOutput,
} from "#packages/job-processing/schema";
export {
  createCandidateInputSchema,
  deleteCandidateInputSchema,
  getCandidateInputSchema,
  listCandidatesInputSchema,
} from "#packages/profile/schema";
export type {
  Candidate,
  CandidateSummary,
  CreateCandidateInput,
  CreateCandidateOutput,
  DeleteCandidateInput,
  DeleteCandidateOutput,
  GetCandidateInput,
  ListCandidatesInput,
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
    /** Uses metadata.id as the stable creation identity; processing continues asynchronously. */
    createCandidate(input: CreateCandidateInput): Promise<ApiResult<CreateCandidateOutput>>;
    /** Retrieves only candidates owned by input.userId; absent and not-owned both return not_found. */
    getCandidate(input: GetCandidateInput): Promise<ApiResult<Candidate>>;
    /** Lists input.userId's candidates that are not deleted, oldest first; empty for unknown users. */
    listCandidates(input: ListCandidatesInput): Promise<ApiResult<CandidateSummary[]>>;
    /** Soft-deletes a candidate; repeats succeed, absent and not-owned both return not_found. */
    deleteCandidate(input: DeleteCandidateInput): Promise<ApiResult<DeleteCandidateOutput>>;
  };
  crawler: {
    /**
     * Queues a crawl of input.urls on input.userId's crawler and returns without waiting; the
     * user's crawls run one at a time.
     */
    crawlJobs(input: StartCrawlInput): Promise<ApiResult<StartCrawlOutput>>;
    /** Retrieves input.userId's latest crawl, in progress or done; latestCrawl is null before the first. */
    getCrawlStatus(input: GetCrawlStatusInput): Promise<ApiResult<CrawlStatus>>;
  };
  jobProcessing: {
    /**
     * Starts matching input.userId's candidate against a stored job; matching continues
     * asynchronously. Absent, deleted or not-owned candidates and absent jobs return not_found.
     */
    matchJob(input: MatchJobInput): Promise<ApiResult<MatchJobOutput>>;
    /** Temporary, for debugging: lists the 100 latest stored jobs, newest posting first. */
    listJobs(): Promise<ApiResult<JobSummary[]>>;
    /** Retrieves the match of input.userId's candidate and a job; absent matches and not-owned candidates return not_found. */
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
      listCandidates: (input) =>
        request("/profile/listCandidates", input, listCandidatesOutputSchema),
      deleteCandidate: (input) =>
        request("/profile/deleteCandidate", input, deleteCandidateOutputSchema),
    },
    crawler: {
      crawlJobs: (input) => request("/crawler/crawlJobs", input, startCrawlOutputSchema),
      getCrawlStatus: (input) => request("/crawler/getCrawlStatus", input, crawlStatusSchema),
    },
    jobProcessing: {
      matchJob: (input) => request("/job-processing/matchJob", input, matchJobOutputSchema),
      listJobs: () => request("/job-processing/listJobs", {}, listJobsOutputSchema),
      getMatch: (input) => request("/job-processing/getMatch", input, matchSchema),
    },
  };
}
