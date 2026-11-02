/**
 * Side-effect-free job processing operation contracts; shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { Schema, Struct } from "effect";

import { userIdSchema } from "#lib/auth";
import { resumeIdSchema } from "#packages/profile/schema";
import { jobIdSchema, jobSchema } from "#packages/structured-job/schema";

/** One stored job as a job picker lists it. */
export const jobSummarySchema = jobSchema.mapFields(
  Struct.pick(["id", "title", "company", "datePosted"]),
);

/** One stored job as a job picker lists it. */
export type JobSummary = typeof jobSummarySchema.Type;

/** Temporary, for debugging: the 100 latest stored jobs, newest posting first. */
export const listLatestJobsOutputSchema = Schema.Array(jobSummarySchema);

/** Caller-generated import batch ID; reuse it when retrying the same submission. */
export const importBatchIdSchema = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("ImportBatchId"),
);

/** Identifies one import batch, not an individual execution attempt. */
export type ImportBatchId = typeof importBatchIdSchema.Type;

const importUrlSchema = Schema.URLFromString.check(
  Schema.makeFilter((url) => url.protocol === "http:" || url.protocol === "https:", {
    expected: "an http(s) URL",
  }),
);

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

/**
 * Prepare the job at a URL, without a user or matching: find or fetch it, then compute its absent
 * structured job and job classifier results.
 */
export const prepareJobInputSchema = Schema.Struct({
  /** Caller-generated; reuse it when retrying the same request, so preparation starts once. */
  requestId: Schema.NonEmptyString,
  url: importUrlSchema,
});

/** Input of job preparation by URL. */
export type PrepareJobInput = typeof prepareJobInputSchema.Type;

/** The job is not stored with its structured job, so it cannot be matched yet. */
export class JobNotPrepared extends Schema.TaggedError<JobNotPrepared>()(
  "JobNotPrepared",
  { jobId: jobIdSchema },
  { httpApiStatus: 412 },
) {}
