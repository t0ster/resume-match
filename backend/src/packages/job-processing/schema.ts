/**
 * Side-effect-free job processing operation contracts; shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { criterionAssessmentSchema } from "#packages/matching-core/schema";
import { jobCriterionSchema, jobSchema } from "#packages/structured-job/schema";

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

/** Input of getMatch: one of the user's resumes and one job. */
export const getMatchInputSchema = z.object({
  userId: z.string().min(1),
  resumeId: z.string().min(1),
  jobId: z.string().min(1),
});

/** Match lookup input scoped to one user's resume. */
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
  criterions: z.record(z.string(), jobCriterionSchema.omit({ id: true })).nullable(),
  /** Job description quotes keyed by the evidence IDs used by criterions. */
  jobEvidence: z.record(z.string(), z.object({ quote: z.string() })),
  /** Cited resume lines keyed by line ID; missing entries indicate unresolved references. */
  resumeEvidence: z.record(z.string(), z.object({ text: z.string() })),
});

/** A match of one resume against one job. */
export type Match = z.infer<typeof matchSchema>;
