/**
 * Restate contracts of job processing: URL imports, preparation and matching. Schemas and
 * declared failures only; `./restate.handlers` implements them.
 *
 * {@link JobImports}, keyed by user ID, holds the user's import batches and starts
 * {@link JobImportBatch} for each; the batch reports its progress back to the user's object. The
 * batch runs one step service call per step: {@link JobFetching}, {@link JobPreparation}, and
 * {@link JobMatching} for each resume's results, so one step's retry never interrupts another.
 * {@link MatchRecomputation} recomputes one match on request; {@link JobUrlPreparation}
 * prepares the job at a URL without a user or matching.
 *
 * Database failures are defects, which Restate retries; declared failures are final.
 */
export * as JobProcessingRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema, Struct } from "effect";

import { userIdSchema } from "#lib/auth";
import { ModelOutputInvalid, ModelRefused, ModelRequestRejected, ModelUnavailable } from "#lib/llm";
import { jobClassifierIdSchema, matchClassifierIdSchema } from "#packages/classify/schema";
import {
  JobPageNotFound,
  JobPageRequestRejected,
  JobPageUnavailable,
  JobPageUnreadable,
  NotAJobPageUrl,
  UnsupportedJobSite,
} from "#packages/job-scraper/schema";
import { JobConversionFailed } from "#packages/job-sources/schema";
import { ResumeNotFound, ResumeNotReady, resumeVersionIdSchema } from "#packages/profile/schema";
import { jobIdSchema, StructuredJobEvidenceNotFound } from "#packages/structured-job/schema";

import {
  importBatchIdSchema,
  importBatchSchema,
  importUrlsInputSchema,
  importUrlsOutputSchema,
  JobNotPrepared,
  listImportsOutputSchema,
  recomputeMatchInputSchema,
  prepareJobInputSchema,
} from "./schema";

/** Failures of finding or fetching a job by URL. */
export const findJobError = Schema.Union([
  UnsupportedJobSite,
  NotAJobPageUrl,
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
  JobConversionFailed,
]);

/** Failures of computing a classifier result or criterion assessments: model calls. */
export const computeResultError = Schema.Union([
  ModelUnavailable,
  ModelRequestRejected,
  ModelOutputInvalid,
  ModelRefused,
]);

/** Failures of computing a structured job. */
export const structureJobError = Schema.Union([
  ...computeResultError.members,
  StructuredJobEvidenceNotFound,
]);

/** Failures of finding or fetching a job by URL. */
export type FindJobError = typeof findJobError.Type;
/** Failures of computing a classifier result or criterion assessments. */
export type ComputeResultError = typeof computeResultError.Type;
/** Failures of computing a structured job. */
export type StructureJobError = typeof structureJobError.Type;
/** Failures of any import step. */
export type ImportStepError = FindJobError | StructureJobError;

/** Some results of matching a job against resumes could not be computed; others are stored. */
export class MatchingIncomplete extends Schema.TaggedError<MatchingIncomplete>()(
  "MatchingIncomplete",
  {
    /** Matching steps that failed. */
    failed: Schema.Number,
    /** Matching steps run. */
    total: Schema.Number,
    /** Each failed step's error. */
    errors: Schema.Array(computeResultError),
  },
) {}

/** Finds stored jobs by URL and fetches absent ones. */
export const JobFetching = Restate.service(
  "JobFetching",
  {
    /** The ID of the job at the URL; fetches and stores the job only when it is not stored. */
    findOrFetchJob: Restate.handler({
      input: prepareJobInputSchema.fields.url,
      success: jobIdSchema,
      error: findJobError,
    }),
  },
  { ingressPrivate: true },
);

/** Computes a stored job's absent preparation results, each its own invocation. */
export const JobPreparation = Restate.service(
  "JobPreparation",
  {
    /** Extracts and stores the job's structured job, unless stored. */
    structureJob: Restate.handler({
      input: jobIdSchema,
      success: Schema.Void,
      error: structureJobError,
    }),
    /** Computes and stores one job classifier result, unless stored. */
    classifyJob: Restate.handler({
      input: Schema.Struct({
        jobId: jobIdSchema,
        classifier: jobClassifierIdSchema,
      }),
      success: Schema.Void,
      error: computeResultError,
    }),
  },
  { ingressPrivate: true },
);

/** Computes a resume version's absent results for a prepared job, each its own invocation. */
export const JobMatching = Restate.service(
  "JobMatching",
  {
    /**
     * Matches a ready resume version against the job's structured job and stores the criterion
     * assessments, unless stored or `recompute`. The match is processing meanwhile, and failed
     * when matching ends without storing them.
     */
    assessCriterions: Restate.handler({
      input: Schema.Struct({
        resumeVersionId: resumeVersionIdSchema,
        jobId: jobIdSchema,
        recompute: Schema.Boolean,
      }),
      success: Schema.Void,
      error: computeResultError,
    }),
    /** Computes and stores one match classifier result, unless stored or `recompute`. */
    classifyMatch: Restate.handler({
      input: Schema.Struct({
        resumeVersionId: resumeVersionIdSchema,
        jobId: jobIdSchema,
        classifier: matchClassifierIdSchema,
        recompute: Schema.Boolean,
      }),
      success: Schema.Void,
      error: computeResultError,
    }),
  },
  { ingressPrivate: true },
);

/**
 * Runs one import batch: finds or fetches each URL's job and prepares it, then matches each
 * resume the user had ready when the batch started against each prepared job. A URL is ready
 * once its job has its structured job, failed if that failed; classifier and matching failures
 * are not reported. A defect stops the batch as failed.
 */
export const JobImportBatch = Restate.service(
  "JobImportBatch",
  {
    /** Imports the batch's URLs and matches the ready resumes; reports to {@link JobImports}. */
    run: Restate.handler({
      input: Schema.Struct({ userId: userIdSchema, batch: importBatchSchema }),
      success: Schema.Void,
    }),
  },
  { ingressPrivate: true },
);

/** A user's URL import batches, keyed by user ID. */
export const JobImports = Restate.object("JobImports", {
  /**
   * Starts importing URLs and returns without waiting; the batch is listed at once. Resubmitting
   * a listed batch ID starts nothing; the first submission's URLs win.
   */
  importUrls: Restate.handler({
    input: importUrlsInputSchema.mapFields(Struct.omit(["userId"])),
    success: importUrlsOutputSchema,
  }),
  /** The user's batches, newest submission first: running, and recently completed or failed. */
  listImports: Restate.shared(
    Restate.handler({ input: Schema.Void, success: listImportsOutputSchema }),
  ),
  /**
   * Replaces a running batch's progress; finished batches cannot regress, and are removed a day
   * after they finish.
   */
  saveProgress: Restate.handler({
    input: importBatchSchema,
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
  /** Removes a batch from the user's list; sent only by `saveProgress`, delayed. */
  removeBatch: Restate.handler({
    input: importBatchIdSchema,
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
});

/**
 * Matches one prepared job against one of the user's ready resumes on request: its criterion
 * assessments and every match classifier result, recomputing stored ones, unlike an import batch.
 */
export const MatchRecomputation = Restate.service("MatchRecomputation", {
  /** Checks the resume and the job, then starts `run` without waiting. */
  start: Restate.handler({
    input: recomputeMatchInputSchema,
    success: Schema.Void,
    error: Schema.Union([ResumeNotFound, ResumeNotReady, JobNotPrepared]),
  }),
  /**
   * Rechecks the resume and the job, then recomputes every result and returns once each is
   * stored; the last computation wins.
   */
  run: Restate.handler({
    input: recomputeMatchInputSchema,
    success: Schema.Void,
    error: Schema.Union([ResumeNotFound, ResumeNotReady, JobNotPrepared, MatchingIncomplete]),
    options: { ingressPrivate: true },
  }),
});

/**
 * Prepares the job at a URL without a user or matching: finds or fetches it, then computes its
 * absent structured job and job classifier results, as an import batch does.
 */
export const JobUrlPreparation = Restate.service("JobUrlPreparation", {
  /**
   * The job's ID once every step settled; fails when finding the job or its structured job
   * failed. Job classifier failures are not reported. Callers start it with an idempotency key.
   */
  prepareJob: Restate.handler({
    input: prepareJobInputSchema.mapFields(Struct.omit(["requestId"])),
    success: Schema.Struct({ jobId: jobIdSchema }),
    error: Schema.Union([...findJobError.members, ...structureJobError.members]),
  }),
});
