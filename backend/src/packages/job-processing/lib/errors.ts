import { Schema } from "effect";

import {
  type ModelError,
  ModelOutputInvalid,
  ModelRefused,
  ModelRequestRejected,
  ModelUnavailable,
} from "#lib/llm";
import { failureSchemaFor } from "#lib/restate-effect";
import {
  JobPageNotFound,
  JobPageRequestRejected,
  JobPageUnavailable,
  JobPageUnreadable,
  NotAJobPageUrl,
  UnsupportedJobSite,
} from "#packages/job-scraper";
import { type FetchJobError, JobConversionFailed } from "#packages/job-sources";
import { StructuredJobEvidenceNotFound } from "#packages/structured-job";

const jobStoreErrorFields = {
  operation: Schema.String,
  /** PostgreSQL SQLSTATE or the connection error code. */
  code: Schema.String,
  cause: Schema.Defect(),
};

/** A temporary database failure; another attempt may recover. */
export class JobStoreUnavailable extends Schema.TaggedError<JobStoreUnavailable>()(
  "JobStoreUnavailable",
  jobStoreErrorFields,
) {
  override get message() {
    return `Job store unavailable during ${this.operation}`;
  }
}

/** A database failure that retrying cannot resolve, such as missing permissions. */
export class JobStoreFailed extends Schema.TaggedError<JobStoreFailed>()(
  "JobStoreFailed",
  jobStoreErrorFields,
) {
  override get message() {
    return `Job store failed during ${this.operation}`;
  }
}

/** Expected database failures, classified at the persistence boundary. */
export type JobStoreError = JobStoreUnavailable | JobStoreFailed;

/** Expected failures when finding or fetching a job by URL. */
export type FindJobError = FetchJobError | JobStoreError;

/** Expected failures when computing a classifier result or a match. */
export type ComputeResultError = JobStoreError | ModelError;

/** Expected failures when computing a structured job. */
export type StructureJobError = ComputeResultError | StructuredJobEvidenceNotFound;

/** Expected failures of any import step. */
export type ImportStepError = FindJobError | StructureJobError;

/*
 * Schemas of the errors that cross Restate calls, to decode them back into their classes. They
 * restate the error unions on purpose, as serialization boundaries do; each is checked at compile
 * time to match its type exactly.
 */

/** Schema of {@link JobStoreError}. */
export const jobStoreErrorSchema = failureSchemaFor<JobStoreError>()(
  Schema.Union([JobStoreUnavailable, JobStoreFailed]),
);

/** Schema of {@link FindJobError}. */
export const findJobErrorSchema = failureSchemaFor<FindJobError>()(
  Schema.Union([
    UnsupportedJobSite,
    NotAJobPageUrl,
    JobPageNotFound,
    JobPageUnavailable,
    JobPageRequestRejected,
    JobPageUnreadable,
    JobConversionFailed,
    ...jobStoreErrorSchema.members,
  ]),
);

/** Schema of {@link ComputeResultError}. */
export const computeResultErrorSchema = failureSchemaFor<ComputeResultError>()(
  Schema.Union([
    ...jobStoreErrorSchema.members,
    ModelUnavailable,
    ModelRequestRejected,
    ModelOutputInvalid,
    ModelRefused,
  ]),
);

/** Schema of {@link StructureJobError}. */
export const structureJobErrorSchema = failureSchemaFor<StructureJobError>()(
  Schema.Union([...computeResultErrorSchema.members, StructuredJobEvidenceNotFound]),
);

/** Schema of {@link ImportStepError}. */
export const importStepErrorSchema = failureSchemaFor<ImportStepError>()(
  Schema.Union([
    ...findJobErrorSchema.members,
    ModelUnavailable,
    ModelRequestRejected,
    ModelOutputInvalid,
    ModelRefused,
    StructuredJobEvidenceNotFound,
  ]),
);

/** The job is not stored with its structured job, so it cannot be matched. */
export class JobNotPrepared extends Schema.TaggedError<JobNotPrepared>()("JobNotPrepared", {
  jobId: Schema.String,
}) {
  override get message() {
    return `Job ${this.jobId} is not prepared for matching`;
  }
}

/** The requested resume is absent, deleted or not owned by the user. */
export class MatchingResumeNotFound extends Schema.TaggedError<MatchingResumeNotFound>()(
  "MatchingResumeNotFound",
  { resumeId: Schema.String },
) {
  /** Does not distinguish missing, deleted and not-owned resumes. */
  override get message() {
    return `Matching resume not found: ${this.resumeId}`;
  }
}

/** The owned resume is still processing and cannot be matched yet. */
export class MatchingResumeNotReady extends Schema.TaggedError<MatchingResumeNotReady>()(
  "MatchingResumeNotReady",
  { resumeId: Schema.String },
) {
  /** Explains why matching cannot start without including resume content. */
  override get message() {
    return `Matching resume is not ready: ${this.resumeId}`;
  }
}

/** Some results of matching a job against a user's resumes could not be computed; others are stored. */
export class MatchingIncomplete extends Schema.TaggedError<MatchingIncomplete>()(
  "MatchingIncomplete",
  {
    /** Matching steps that failed. */
    failed: Schema.Number,
    /** Matching steps run. */
    total: Schema.Number,
    /** Each failed step's error. */
    errors: Schema.Array(computeResultErrorSchema),
  },
) {
  override get message() {
    return `${this.failed} of ${this.total} matching results could not be computed`;
  }
}
