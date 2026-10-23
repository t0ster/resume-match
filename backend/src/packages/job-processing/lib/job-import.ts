import { Effect } from "effect";

import type { ModelError } from "#lib/llm";
import type { FetchJobError } from "#packages/job-sources";
import type { StructuredJobEvidenceNotFound } from "#packages/structured-job";

import type { JobStoreError } from "./errors";

/** Expected failures when fetching, storing and preparing a job. */
export type ImportJobError =
  | FetchJobError
  | JobStoreError
  | ModelError
  | StructuredJobEvidenceNotFound;

/** Expected failures when storing a match and its resume–job classifier results. */
export type MatchImportedJobError = JobStoreError | ModelError;

/**
 * Fetches the job posting at `url`, stores the job, and prepares it for matching: its structured
 * job and job classifier results. Returns the job ID.
 * Not implemented yet; executing this Effect fails with a defect.
 */
export const importJobFromUrl = Effect.fn("JobProcessing.importJobFromUrl")(function* (
  _url: string,
): Effect.fn.Return<string, ImportJobError> {
  return yield* Effect.die(new Error("Job URL import is not implemented"));
});

/**
 * Matches a ready resume against an imported job: adds the job to the resume's job list with its
 * match and resume–job classifier results.
 * Not implemented yet; executing this Effect fails with a defect.
 */
export const matchImportedJob = Effect.fn("JobProcessing.matchImportedJob")(function* (
  _resumeId: string,
  _jobId: string,
): Effect.fn.Return<void, MatchImportedJobError> {
  return yield* Effect.die(new Error("Imported job matching is not implemented"));
});
