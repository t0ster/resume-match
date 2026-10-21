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
