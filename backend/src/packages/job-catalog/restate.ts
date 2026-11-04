/**
 * Restate contracts of the job catalog: finding or fetching jobs by URL, and preparing them.
 * Schemas and declared failures only; `./restate.handlers` implements them.
 *
 * {@link JobFetching} and {@link JobPreparation} run one durable step per invocation, so one
 * step's retry never interrupts another; job processing's import batches call them too.
 * {@link JobUrlPreparation} prepares the job at a URL without a user or matching.
 *
 * Database failures are defects, which Restate retries; declared failures are final.
 */
export * as JobCatalogRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema, Struct } from "effect";

import { ModelOutputInvalid, ModelRefused, ModelRequestRejected, ModelUnavailable } from "#lib/llm";
import { jobClassifierIdSchema } from "#packages/classify/schema";
import {
  JobPageNotFound,
  JobPageRequestRejected,
  JobPageUnavailable,
  JobPageUnreadable,
  NotAJobPageUrl,
  UnsupportedJobSite,
} from "#packages/job-scraper/schema";
import { JobConversionFailed } from "#packages/job-sources/schema";
import { jobIdSchema, StructuredJobEvidenceNotFound } from "#packages/structured-job/schema";

import { prepareJobInputSchema } from "./schema";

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

/**
 * Prepares the job at a URL without a user or matching: finds or fetches it, then computes its
 * absent structured job and job classifier results, as an import batch does.
 */
export const JobUrlPreparation = Restate.service("JobUrlPreparation", {
  /**
   * Operators' backfill: sends every stored job's current `JobChanged`, by job ID in batches, so
   * the listener's read model catches up. Repeating it is harmless.
   */
  backfillJobChanges: Restate.handler({
    input: Schema.Void,
    success: Schema.Struct({ jobs: Schema.Number }),
  }),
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
