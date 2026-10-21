/**
 * Side-effect-free matching contracts, shared by the matcher, storage and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

/** Whether a candidate meets one job criterion; missing evidence is `unknown`, not `not_met`. */
export const assessmentSchema = z.enum(["met", "not_met", "unknown"]);

/** Assessment inferred from `assessmentSchema`. */
export type Assessment = z.infer<typeof assessmentSchema>;

/** Assessment of one job criterion against a candidate resume. Missing evidence is `unknown`, not `not_met`. */
export const criterionAssessmentSchema = z.object({
  /** Criterion ID in the matched structured job. */
  criterionId: z.string().min(1),
  assessment: assessmentSchema,
  /** Line IDs in the matched structured candidate; empty when nothing in the resume relates. */
  candidateEvidenceIds: z.array(z.string()),
  /** Short justification grounded in the cited evidence. */
  reason: z.string(),
  /** Question to ask the candidate when `assessment` is "unknown". */
  followUpQuestion: z.string().optional(),
});

/** Criterion assessment inferred from `criterionAssessmentSchema`. */
export type CriterionAssessment = z.infer<typeof criterionAssessmentSchema>;
