/**
 * Side-effect-free job processing operation contracts; shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { classifierResultsSchema } from "#packages/classify/schema";
import { jobSchema, structuredJobSchema } from "#packages/structured-job/schema";

/** One stored job as a job picker lists it. */
export const jobSummarySchema = jobSchema.pick({
  id: true,
  title: true,
  company: true,
  datePosted: true,
});

/** One stored job as a job picker lists it. */
export type JobSummary = z.infer<typeof jobSummarySchema>;

/** Temporary, for debugging: the 100 latest stored jobs, newest posting first. */
export const listLatestJobsOutputSchema = z.array(jobSummarySchema);

/** Caller-generated import batch ID; reuse it when retrying the same submission. */
export const importBatchIdSchema = z.uuid().brand<"ImportBatchId">();

/** Identifies one import batch, not an individual execution attempt. */
export type ImportBatchId = z.infer<typeof importBatchIdSchema>;

const importUserIdSchema = z.string().regex(/\S/);
const importUrlSchema = z.url({ protocol: /^https?$/ });

/**
 * Import URLs for a user supplied by the authenticated server. The batch snapshots ready,
 * non-deleted resumes when it starts. Processing resumes require a later import.
 */
export const importUrlsInputSchema = z.object({
  userId: importUserIdSchema,
  batchId: importBatchIdSchema,
  urls: z.array(importUrlSchema).min(1),
});

/** Submission accepts raw IDs; the owning boundary parses them before processing. */
export type ImportUrlsInput = z.input<typeof importUrlsInputSchema>;

/** A durable submission receipt, returned without waiting for import or matching. */
export const importUrlsOutputSchema = z.object({ batchId: importBatchIdSchema });

/** The first accepted submission wins for a batch ID, including its URLs. */
export type ImportUrlsOutput = z.infer<typeof importUrlsOutputSchema>;

/**
 * URL import progress: completed means all attempts settled; failed means an internal failure
 * stopped the batch. Pending items in a failed batch did not report an outcome.
 */
export const importBatchSchema = z.object({
  id: importBatchIdSchema,
  /** When the batch was submitted, ISO 8601 UTC. */
  submittedAt: z.iso.datetime(),
  status: z.enum(["running", "completed", "failed"]),
  items: z.array(
    z.object({
      url: importUrlSchema,
      job: z.discriminatedUnion("status", [
        z.object({ status: z.literal("pending") }),
        z.object({ status: z.literal("ready"), jobId: z.string().regex(/\S/) }),
        z.object({ status: z.literal("failed"), error: z.string().min(1) }),
      ]),
    }),
  ),
});

/** User-visible progress of one import batch. */
export type ImportBatch = z.infer<typeof importBatchSchema>;

/** List visible imports for an authenticated user. */
export const listImportsInputSchema = z.object({ userId: importUserIdSchema });

/** Input of import listing, scoped to the owning user. */
export type ListImportsInput = z.input<typeof listImportsInputSchema>;

/** Visible import batches, newest submission first; this is not a permanent activity history. */
export const listImportsOutputSchema = z.array(importBatchSchema);

/**
 * Match a prepared job (one with its structured job) against one ready resume owned by the user.
 * The authenticated server supplies the user ID.
 */
export const matchJobInputSchema = z.object({
  userId: importUserIdSchema,
  resumeId: z.string().regex(/\S/),
  jobId: z.string().regex(/\S/),
});

/** Input of job matching, scoped to the owning user. */
export type MatchJobInput = z.input<typeof matchJobInputSchema>;

/** Job matching started; its outcome appears in the selected resume's job list. */
export const matchJobOutputSchema = z.object({});

/** Output of job matching. */
export type MatchJobOutput = z.infer<typeof matchJobOutputSchema>;

/**
 * Prepare the job at a URL, without a user or matching: find or fetch it, then compute its absent
 * structured job and job classifier results.
 */
export const prepareJobInputSchema = z.object({ url: importUrlSchema });

/** Input of job preparation by URL. */
export type PrepareJobInput = z.input<typeof prepareJobInputSchema>;

/** Job preparation by URL started; read its result by the same request ID. */
export const prepareJobOutputSchema = z.object({});

/** Output of starting job preparation by URL. */
export type PrepareJobOutput = z.infer<typeof prepareJobOutputSchema>;

/** Read the result of the job preparation started with this request ID. */
export const getPrepareJobResultInputSchema = z.object({ requestId: z.string().regex(/\S/) });

/** Input of reading a job preparation result. */
export type GetPrepareJobResultInput = z.input<typeof getPrepareJobResultInputSchema>;

/**
 * A job preparation request: pending until every step settled; ready once the job is stored with
 * its structured job; failed when finding the job or its structured job failed, with Restate's
 * failure message. Job classifier failures are not reported.
 */
export const prepareJobResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("pending") }),
  z.object({ status: z.literal("ready"), jobId: z.string().regex(/\S/) }),
  z.object({ status: z.literal("failed"), error: z.string().min(1) }),
]);

/** The result of a job preparation request. */
export type PrepareJobResult = z.infer<typeof prepareJobResultSchema>;

/** Job classifier results stored on a job; each is its own result and absent until computed. */
export const jobClassifierResultsSchema = classifierResultsSchema.pick({
  "job-professionalism": true,
  "job-professionalism-extended": true,
});

/** Read a stored job's preparation. */
export const getJobPreparationInputSchema = z.object({ jobId: z.string().regex(/\S/) });

/** Input of reading a job's preparation. */
export type GetJobPreparationInput = z.input<typeof getJobPreparationInputSchema>;

/** A stored job with its preparation so far: the structured job and each job classifier result. */
export const jobPreparationSchema = jobSummarySchema.extend({
  url: jobSchema.shape.url,
  /** Null until extracted. */
  structured: structuredJobSchema.nullable(),
  classifierResults: jobClassifierResultsSchema,
});

/** A stored job with its preparation so far. */
export type JobPreparation = z.infer<typeof jobPreparationSchema>;
