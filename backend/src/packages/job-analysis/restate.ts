/**
 * Restate contracts of job analysis: computing postings' structured jobs and job classifier
 * results, and re-sending `JobAnalysisChanged`. Schemas and declared failures only;
 * `./restate.handlers` implements them.
 *
 * {@link JobAnalysis}, sent by imports, computes what is absent through
 * {@link JobPreparation}, one durable step per invocation, so one step's retry never interrupts
 * another.
 *
 * Database failures are defects, which Restate retries; declared failures are final.
 */
export * as JobAnalysisRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema } from "effect";

import { modelErrorSchema } from "#lib/llm";
import { jobClassifierIdSchema } from "#packages/classify/schema";
import { jobIdSchema, StructuredJobEvidenceNotFound } from "#packages/structured-job/schema";

/** Failures of computing a structured job. */
export const structureJobError = Schema.Union([
  ...modelErrorSchema.members,
  StructuredJobEvidenceNotFound,
]);

/** Failures of computing a structured job. */
export type StructureJobError = typeof structureJobError.Type;

/** Computes a stored job's absent analysis results, each its own invocation. */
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
      error: modelErrorSchema,
    }),
  },
  { ingressPrivate: true },
);

/**
 * Analyzes stored postings, keyed by job ID: one job's requests run one at a time, so concurrent
 * requests never compute (and pay for) the same results twice.
 */
export const JobAnalysis = Restate.object(
  "JobAnalysis",
  {
    /**
     * Computes the job's absent structured job and job classifier results, independently of each
     * other; failures stay visible as missing results, and a later request computes them again.
     */
    analyze: Restate.handler({ input: Schema.Void, success: Schema.Void }),
  },
  { ingressPrivate: true },
);

/** Operators' recovery of job analysis's events. */
export const JobAnalysisBackfill = Restate.service("JobAnalysisBackfill", {
  /**
   * Sends `JobAnalysis.analyze` for at most `limit` stored postings with an incomplete analysis
   * (no structured job or a missing job classifier result), in job ID order after `afterJobId`.
   * Each send may make paid model calls, and dispatch is asynchronous: `jobs` counts sends, not
   * finished analyses. `next` resumes the scan; null when no postings are left. With `dryRun`,
   * sends nothing and reports what would be sent.
   */
  analyzeMissing: Restate.handler({
    input: Schema.Struct({
      limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 })),
      afterJobId: Schema.optional(jobIdSchema),
      dryRun: Schema.optional(Schema.Boolean),
    }),
    success: Schema.Struct({
      jobs: Schema.Number,
      /** Of `jobs`: those without a structured job. */
      missingStructured: Schema.Number,
      /** Of `jobs`: missing job classifier results, summed. */
      missingClassifierResults: Schema.Number,
      next: Schema.NullOr(jobIdSchema),
    }),
  }),
  /**
   * Sends every stored analysis's current `JobAnalysisChanged`, by job ID in batches, so the
   * listener's read models catch up. Repeating it is harmless.
   */
  backfillJobAnalysisChanges: Restate.handler({
    input: Schema.Void,
    success: Schema.Struct({ jobs: Schema.Number }),
  }),
});
