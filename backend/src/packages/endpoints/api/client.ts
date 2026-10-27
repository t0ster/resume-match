/**
 * Typed HTTP client for the backend API. Importing this entrypoint starts no servers or database
 * connections and reads no environment variables. The caller provides the backend origin.
 * @packageDocumentation
 */
import { Result, Schema } from "effect";

import {
  labelSchema,
  setJobLabelOutputSchema,
  type SetJobLabelInput,
  type SetJobLabelOutput,
  listLabelsOutputSchema,
  type Label,
  type ListLabelsInput,
  type CreateLabelInput,
  getJobOutputSchema,
  listJobEntriesOutputSchema,
  matchSchema,
  setJobSeenOutputSchema,
  setJobStageOutputSchema,
  setJobStarredOutputSchema,
  setJobHiddenOutputSchema,
  setJobNoteOutputSchema,
  type SetJobSeenInput,
  type SetJobSeenOutput,
  type SetJobStageInput,
  type SetJobStageOutput,
  type SetJobStarredInput,
  type SetJobStarredOutput,
  type SetJobHiddenInput,
  type SetJobHiddenOutput,
  type SetJobNoteInput,
  type SetJobNoteOutput,
  type GetJobInput,
  type GetJobOutput,
  type JobListEntry,
  type ListJobEntriesInput,
  type Match,
  type GetMatchInput,
} from "#packages/handjob/schema";
import {
  importUrlsOutputSchema,
  jobPreparationSchema,
  listImportsOutputSchema,
  listLatestJobsOutputSchema,
  matchJobOutputSchema,
  prepareJobOutputSchema,
  prepareJobResultSchema,
  type GetJobPreparationInput,
  type GetPrepareJobResultInput,
  type ImportBatch,
  type ImportUrlsInput,
  type ImportUrlsOutput,
  type JobPreparation,
  type JobSummary,
  type ListImportsInput,
  type MatchJobInput,
  type MatchJobOutput,
  type PrepareJobInput,
  type PrepareJobOutput,
  type PrepareJobResult,
} from "#packages/job-processing/schema";
import {
  profileSchema,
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
  type GetProfileInput,
  type ListResumesInput,
  type Profile,
  type UpdateProfileInput,
} from "#packages/profile/schema";

export {
  setJobLabelInputSchema,
  createLabelInputSchema,
  listLabelsInputSchema,
  labelColorSchema,
  getJobInputSchema,
  getMatchInputSchema,
  listJobEntriesInputSchema,
  setJobSeenInputSchema,
  setJobStageInputSchema,
  setJobStarredInputSchema,
  setJobHiddenInputSchema,
  setJobNoteInputSchema,
} from "#packages/handjob/schema";
export type {
  SetJobLabelInput,
  SetJobLabelOutput,
  Label,
  ListLabelsInput,
  CreateLabelInput,
  GetJobInput,
  GetJobOutput,
  JobListEntry,
  JobListJob,
  JobListMatch,
  ListJobEntriesInput,
  Match,
  GetMatchInput,
  MatchStatus,
  Stage,
  SetJobSeenInput,
  SetJobSeenOutput,
  SetJobStageInput,
  SetJobStageOutput,
  SetJobStarredInput,
  SetJobStarredOutput,
  SetJobHiddenInput,
  SetJobHiddenOutput,
  SetJobNoteInput,
  SetJobNoteOutput,
} from "#packages/handjob/schema";
export {
  importUrlsInputSchema,
  matchJobInputSchema,
  prepareJobInputSchema,
} from "#packages/job-processing/schema";
export type {
  GetJobPreparationInput,
  GetPrepareJobResultInput,
  ImportBatch,
  ImportUrlsInput,
  ImportUrlsOutput,
  JobPreparation,
  JobSummary,
  ListImportsInput,
  MatchJobInput,
  MatchJobOutput,
  PrepareJobInput,
  PrepareJobOutput,
  PrepareJobResult,
} from "#packages/job-processing/schema";
export {
  getProfileInputSchema,
  getResumeInputSchema,
  createResumeInputSchema,
  listResumesInputSchema,
  resumeRefSchema,
  updateProfileInputSchema,
} from "#packages/profile/schema";
export type {
  GetResumeInput,
  ResumeRef,
  ResumeSummary,
  CreateResumeInput,
  CreateResumeOutput,
  DeleteResumeOutput,
  GetProfileInput,
  ListResumesInput,
  Profile,
  Resume,
  UpdateProfileInput,
} from "#packages/profile/schema";

/** Expected HTTP client failure; messages never include response bodies or submitted resumes. */
export type ApiClientError = {
  code: "invalid_input" | "not_found" | "conflict" | "not_prepared" | "unavailable";
  message: string;
};

/** Success or an expected HTTP, transport, or response-decoding failure. */
export type ApiResult<T> =
  | { status: "success"; data: T }
  | { status: "error"; error: ApiClientError };

/** Backend operations grouped by their owning service, not by HTTP resources. */
export interface ApiClient {
  profile: {
    /** The user's candidate facts and preferences; an empty profile for unknown users. */
    getProfile(input: GetProfileInput): Promise<ApiResult<Profile>>;
    /** Replaces the user's candidate facts and preferences; returns the stored profile. */
    updateProfile(input: UpdateProfileInput): Promise<ApiResult<Profile>>;
    /**
     * Creates a resume; processing continues asynchronously. Reuse requestId to retrieve the
     * retained first result. A different request for an already-taken resumeId conflicts.
     */
    createResume(
      input: CreateResumeInput,
      options: { requestId: string },
    ): Promise<ApiResult<CreateResumeOutput>>;
    /** Retrieves a resume owned by input.userId; absent, deleted and not-owned return not_found. */
    getResume(input: GetResumeInput): Promise<ApiResult<Resume>>;
    /** Lists input.userId's resumes that are not deleted, oldest first; empty for unknown users. */
    listResumes(input: ListResumesInput): Promise<ApiResult<readonly ResumeSummary[]>>;
    /**
     * Soft-deletes a resume; repeats succeed, absent and not-owned both return not_found. Its
     * matches leave the job list; jobs, triage and labels remain.
     */
    deleteResume(input: ResumeRef): Promise<ApiResult<DeleteResumeOutput>>;
  };
  jobProcessing: {
    /** Temporary, for debugging: lists the 100 latest stored jobs, newest posting first. */
    listLatestJobs(): Promise<ApiResult<readonly JobSummary[]>>;
    /**
     * Starts importing URLs into input.userId's job list, matching every ready resume, and returns without waiting.
     * Processing resumes require a later import. Retries reuse input.batchId; the first URLs win.
     */
    importUrls(input: ImportUrlsInput): Promise<ApiResult<ImportUrlsOutput>>;
    /** Lists input.userId's recent import batches with progress, newest first. */
    listImports(input: ListImportsInput): Promise<ApiResult<readonly ImportBatch[]>>;
    /**
     * Starts matching a prepared job (its structured job stored) against only input.resumeId,
     * owned by input.userId, and returns without waiting. Missing, deleted or not-owned resumes
     * return not_found; processing resumes and unprepared or unknown jobs return not_prepared.
     * The match appears in the job list entry's matches as processing, then ready or failed. Stored
     * matches and match classifier results are computed again; the last computation wins.
     */
    matchJob(input: MatchJobInput): Promise<ApiResult<MatchJobOutput>>;
    /**
     * Starts preparing the job at input.url and returns without waiting: finds or fetches it, then
     * computes its absent structured job and job classifier results; no user, no matching. Retries
     * of one preparation reuse requestId; read its result with getPrepareJobResult.
     */
    prepareJob(
      input: PrepareJobInput,
      options: { requestId: string },
    ): Promise<ApiResult<PrepareJobOutput>>;
    /**
     * The result of the preparation started with input.requestId: pending, ready with the job ID,
     * or failed; unknown or expired (after a day) request IDs return not_found.
     */
    getPrepareJobResult(input: GetPrepareJobResultInput): Promise<ApiResult<PrepareJobResult>>;
    /** A stored job with its structured job and job classifier results so far; absent returns not_found. */
    getJobPreparation(input: GetJobPreparationInput): Promise<ApiResult<JobPreparation>>;
  };
  handjob: {
    /** Sets one owned label on profile jobs atomically; repeats are no-ops, missing ownership returns not_found. */
    setJobLabel(input: SetJobLabelInput): Promise<ApiResult<SetJobLabelOutput>>;
    /** Lists the profile's saved labels across every resume scope, oldest first. */
    listLabels(input: ListLabelsInput): Promise<ApiResult<readonly Label[]>>;
    /** Creates one saved label; repeated calls create separate labels. */
    createLabel(input: CreateLabelInput): Promise<ApiResult<Label>>;
    /**
     * Marks jobs of input.userId's job list seen/unseen atomically; repeats retain existing seen
     * times. Triage is shared by all the user's resumes; jobs outside the list return not_found.
     */
    setJobSeen(input: SetJobSeenInput): Promise<ApiResult<SetJobSeenOutput>>;
    /** Sets jobs' stage atomically, marking transitions seen and recording their time. */
    setJobStage(input: SetJobStageInput): Promise<ApiResult<SetJobStageOutput>>;
    /** Stars or unstars jobs atomically without marking them seen. */
    setJobStarred(input: SetJobStarredInput): Promise<ApiResult<SetJobStarredOutput>>;
    /** Hides or restores jobs atomically; both actions mark them seen. */
    setJobHidden(input: SetJobHiddenInput): Promise<ApiResult<SetJobHiddenOutput>>;
    /** Saves one private job note; blank input clears it without marking seen. */
    setJobNote(input: SetJobNoteInput): Promise<ApiResult<SetJobNoteOutput>>;
    /** Reads the job, the user's note and job-only classifiers; jobs outside the user's job list return not_found. */
    getJob(input: GetJobInput): Promise<ApiResult<GetJobOutput>>;
    /** Retrieves the match of input.userId's resume and a job; absent matches and not-owned resumes return not_found. */
    getMatch(input: GetMatchInput): Promise<ApiResult<Match>>;
    /**
     * Lists every job of input.userId's job list, newest posting first, including hidden/offline
     * jobs and jobs without matches; each entry holds one match per resume that is not deleted
     * and has one, oldest resume first. Empty when none, also for unknown users.
     */
    listJobEntries(input: ListJobEntriesInput): Promise<ApiResult<readonly JobListEntry[]>>;
  };
}

/** Creates a service-namespaced client; requests use POST JSON with a 30-second timeout and no retries. */
export function createApiClient({ baseUrl }: { baseUrl: string }): ApiClient {
  async function request<T>(
    path: string,
    input: unknown,
    schema: Schema.Decoder<T>,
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
          409: { code: "conflict", message: "Resume already exists." },
          412: { code: "not_prepared", message: "Job or resume is not ready for matching." },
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
      const parsed = Schema.decodeUnknownResult(schema)(body);
      if (Result.isFailure(parsed)) {
        return {
          status: "error",
          error: { code: "unavailable", message: "Backend API returned an unexpected response." },
        };
      }
      return { status: "success", data: parsed.success };
    } catch {
      return {
        status: "error",
        error: { code: "unavailable", message: "Backend API request failed." },
      };
    }
  }

  return {
    profile: {
      getProfile: (input) => request("/profile/getProfile", input, profileSchema),
      updateProfile: (input) => request("/profile/updateProfile", input, profileSchema),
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
      matchJob: (input) => request("/job-processing/matchJob", input, matchJobOutputSchema),
      prepareJob: (input, { requestId }) =>
        request("/job-processing/prepareJob", { requestId, input }, prepareJobOutputSchema),
      getPrepareJobResult: (input) =>
        request("/job-processing/getPrepareJobResult", input, prepareJobResultSchema),
      getJobPreparation: (input) =>
        request("/job-processing/getJobPreparation", input, jobPreparationSchema),
    },
    handjob: {
      setJobLabel: (input) => request("/handjob/setJobLabel", input, setJobLabelOutputSchema),
      listLabels: (input) => request("/handjob/listLabels", input, listLabelsOutputSchema),
      createLabel: (input) => request("/handjob/createLabel", input, labelSchema),
      setJobSeen: (input) => request("/handjob/setJobSeen", input, setJobSeenOutputSchema),
      setJobStage: (input) => request("/handjob/setJobStage", input, setJobStageOutputSchema),
      setJobStarred: (input) => request("/handjob/setJobStarred", input, setJobStarredOutputSchema),
      setJobHidden: (input) => request("/handjob/setJobHidden", input, setJobHiddenOutputSchema),
      setJobNote: (input) => request("/handjob/setJobNote", input, setJobNoteOutputSchema),
      getJob: (input) => request("/handjob/getJob", input, getJobOutputSchema),
      getMatch: (input) => request("/handjob/getMatch", input, matchSchema),
      listJobEntries: (input) =>
        request("/handjob/listJobEntries", input, listJobEntriesOutputSchema),
    },
  };
}
