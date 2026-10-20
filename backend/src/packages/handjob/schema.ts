/**
 * Side-effect-free handjob operation contracts; shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { criterionMatchSchema } from "#packages/matching-core/schema";
import { jobCriterionSchema, jobSchema } from "#packages/structured-job/schema";

/** Input of Handjob/matchJob: one of the user's candidates and one stored job. */
export const matchJobInputSchema = z.object({
  userId: z.string().min(1),
  candidateId: z.string().min(1),
  jobId: z.string().min(1),
});

/** Matching input scoped to one user's candidate. */
export type MatchJobInput = z.infer<typeof matchJobInputSchema>;

/** Acknowledges a started match without waiting for it; the fit is processing until matched. */
export const matchJobOutputSchema = z.object({
  candidateId: z.string().min(1),
  jobId: z.string().min(1),
});

/** Match start acknowledgement, not the match. */
export type MatchJobOutput = z.infer<typeof matchJobOutputSchema>;

/** One stored job as a job picker lists it. */
export const jobSummarySchema = jobSchema.pick({
  id: true,
  title: true,
  company: true,
  datePosted: true,
});

/** One stored job as a job picker lists it. */
export type JobSummary = z.infer<typeof jobSummarySchema>;

/** Every stored job, newest posting first. */
export const listJobsOutputSchema = z.array(jobSummarySchema);

/** Input of Handjob/getFit: one of the user's candidates and one job. */
export const getFitInputSchema = matchJobInputSchema;

/** Fit lookup input scoped to one user's candidate. */
export type GetFitInput = z.infer<typeof getFitInputSchema>;

/** A fit's screening: match status, criterion matches and the job's criterions they refer to. */
export const fitSchema = z.object({
  matchStatus: z.enum(["processing", "ready"]),
  /** One entry per job criterion, in job order; null until first matched. */
  criterionMatches: z.array(criterionMatchSchema).nullable(),
  /** The job's structured job criterions; null until extracted. */
  criterions: z.array(jobCriterionSchema).nullable(),
});

/** A fit's screening. */
export type Fit = z.infer<typeof fitSchema>;
