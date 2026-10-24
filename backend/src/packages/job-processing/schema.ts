/**
 * Side-effect-free job processing operation contracts; shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { jobSchema } from "#packages/structured-job/schema";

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
 * Match a prepared job (one with its structured job) against the user's ready resumes, supplied
 * by the authenticated server.
 */
export const matchJobInputSchema = z.object({
  userId: importUserIdSchema,
  jobId: z.string().regex(/\S/),
});

/** Input of job matching, scoped to the owning user. */
export type MatchJobInput = z.input<typeof matchJobInputSchema>;

/** Job matching started; each match's outcome appears in the resume's job list. */
export const matchJobOutputSchema = z.object({});

/** Output of job matching. */
export type MatchJobOutput = z.infer<typeof matchJobOutputSchema>;
