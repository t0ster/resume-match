/**
 * Side-effect-free job analysis contracts. A catalog job's analysis is its structured job and job
 * classifier results, owned by job-analysis.
 * @packageDocumentation
 */
import { Schema } from "effect";

import { jobClassifierResultsSchema } from "#packages/classify/schema";
import { jobIdSchema, structuredJobSchema } from "#packages/structured-job/schema";

/**
 * A job's analysis was written: its analysis as persisted at `revision`, which every write
 * increments. Sent after every analysis write step (also when it skipped its write), and again by
 * backfill; a consumer keeps the highest revision, so repeated and out-of-order events are harmless.
 */
export const jobAnalysisChangedSchema = Schema.Struct({
  jobId: jobIdSchema,
  revision: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
  /** Null until extracted. */
  structured: Schema.NullOr(structuredJobSchema),
  /** Job classifier results so far. */
  classifiers: jobClassifierResultsSchema,
});

/** A job's analysis as of one revision. */
export type JobAnalysisChanged = typeof jobAnalysisChangedSchema.Type;
