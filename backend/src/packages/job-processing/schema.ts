/**
 * Side-effect-free job processing operation contracts; shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { Schema } from "effect";

import { userIdSchema } from "#lib/auth";
import { importUrlSchema } from "#packages/job-catalog/schema";
import { resumeIdSchema } from "#packages/profile/schema";
import { jobIdSchema } from "#packages/structured-job/schema";

/** Caller-generated import batch ID; reuse it when retrying the same submission. */
export const importBatchIdSchema = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("ImportBatchId"),
);

/** Identifies one import batch, not an individual execution attempt. */
export type ImportBatchId = typeof importBatchIdSchema.Type;

/** A job outcome: pending, ready with the job ID, or failed with an error message. */
const jobOutcomeSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal("pending") }),
  Schema.Struct({ status: Schema.Literal("ready"), jobId: jobIdSchema }),
  Schema.Struct({
    status: Schema.Literal("failed"),
    error: Schema.NonEmptyString,
  }),
]);

/**
 * Import URLs for a user supplied by the authenticated server. The batch snapshots ready,
 * non-deleted resumes when it starts. Processing resumes require a later import.
 */
export const importUrlsInputSchema = Schema.Struct({
  userId: userIdSchema,
  batchId: importBatchIdSchema,
  urls: Schema.Array(importUrlSchema).check(Schema.isMinLength(1)),
});

/** Input of URL import submission. */
export type ImportUrlsInput = typeof importUrlsInputSchema.Type;

/** A durable submission receipt, returned without waiting for import or matching. */
export const importUrlsOutputSchema = Schema.Struct({ batchId: importBatchIdSchema });

/** The first accepted submission wins for a batch ID, including its URLs. */
export type ImportUrlsOutput = typeof importUrlsOutputSchema.Type;

/**
 * URL import progress: completed means all attempts settled; failed means an internal failure
 * stopped the batch. Pending items in a failed batch did not report an outcome.
 */
export const importBatchSchema = Schema.Struct({
  id: importBatchIdSchema,
  /** When the batch was submitted. */
  submittedAt: Schema.DateTimeUtcFromString,
  status: Schema.Literals(["running", "completed", "failed"]),
  items: Schema.Array(Schema.Struct({ url: importUrlSchema, job: jobOutcomeSchema })),
});

/** User-visible progress of one import batch. */
export type ImportBatch = typeof importBatchSchema.Type;

/** List visible imports for an authenticated user. */
export const listImportsInputSchema = Schema.Struct({ userId: userIdSchema });

/** Input of import listing, scoped to the owning user. */
export type ListImportsInput = typeof listImportsInputSchema.Type;

/** Visible import batches, newest submission first; this is not a permanent activity history. */
export const listImportsOutputSchema = Schema.Array(importBatchSchema);

/**
 * Match a prepared job (one with its structured job) against one ready resume owned by the user.
 * The authenticated server supplies the user ID.
 */
export const recomputeMatchInputSchema = Schema.Struct({
  userId: userIdSchema,
  resumeId: resumeIdSchema,
  jobId: jobIdSchema,
});

/** Input of job matching, scoped to the owning user. */
export type RecomputeMatchInput = typeof recomputeMatchInputSchema.Type;

/** The job is not stored with its structured job, so it cannot be matched yet. */
export class JobNotPrepared extends Schema.TaggedError<JobNotPrepared>()(
  "JobNotPrepared",
  { jobId: jobIdSchema },
  { httpApiStatus: 412 },
) {}
