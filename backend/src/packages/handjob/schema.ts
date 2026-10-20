/**
 * Side-effect-free handjob operation contracts; shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { criterionMatchSchema } from "#packages/matching-core/schema";

/** Input of Handjob/matchJob: one of the user's candidates and one crawled job. */
export const matchJobInputSchema = z.object({
  userId: z.string().min(1),
  candidateId: z.string().min(1),
  jobId: z.string().min(1),
});

/** Matching input scoped to one user's candidate. */
export type MatchJobInput = z.infer<typeof matchJobInputSchema>;

/**
 * Matching outcome: the stored criterion matches, or nothing while the candidate's resume is
 * still processing.
 */
export const matchJobOutputSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("matched"),
    /** One entry per job criterion, in job order. */
    criterionMatches: z.array(criterionMatchSchema),
  }),
  z.object({ status: z.literal("candidate_processing") }),
]);

/** Matching outcome. */
export type MatchJobOutput = z.infer<typeof matchJobOutputSchema>;
