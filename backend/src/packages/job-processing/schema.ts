/**
 * Side-effect-free job processing operation contracts; shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { criterionAssessmentSchema } from "#packages/matching-core/schema";
import { jobCriterionSchema, jobSchema } from "#packages/structured-job/schema";

/** Input of matchJob: one of the user's candidates and one stored job. */
export const matchJobInputSchema = z.object({
  userId: z.string().min(1),
  candidateId: z.string().min(1),
  jobId: z.string().min(1),
});

/** Matching input scoped to one user's candidate. */
export type MatchJobInput = z.infer<typeof matchJobInputSchema>;

/** Acknowledges a started match without waiting for it; the match is processing until done. */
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

/** Temporary, for debugging: the 100 latest stored jobs, newest posting first. */
export const listJobsOutputSchema = z.array(jobSummarySchema);

/** Input of getMatch: one of the user's candidates and one job. */
export const getMatchInputSchema = matchJobInputSchema;

/** Match lookup input scoped to one user's candidate. */
export type GetMatchInput = z.infer<typeof getMatchInputSchema>;

/** A match: its status, criterion assessments and the job's criterions they refer to. */
export const matchSchema = z.object({
  status: z.enum(["processing", "ready"]),
  /**
   * Month the criterion assessments are as of, "YYYY-MM"; null until first matched. Durations of
   * current roles count up to it, so assessments from an earlier month may be outdated.
   */
  asOf: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .nullable(),
  /** One entry per job criterion, in job order; null until first matched. */
  criterionAssessments: z.array(criterionAssessmentSchema).nullable(),
  /** The job's structured job criterions; null until extracted. */
  criterions: z.array(jobCriterionSchema).nullable(),
});

/** A match of one candidate against one job. */
export type Match = z.infer<typeof matchSchema>;
