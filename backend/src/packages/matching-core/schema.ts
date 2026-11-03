/**
 * Side-effect-free matching contracts, shared by the matcher, storage and HTTP clients.
 * @packageDocumentation
 */
import { Schema } from "effect";

import { yearMonthSchema } from "#lib/dates";
import { criterionIdSchema, type StructuredJob } from "#packages/structured-job/schema";
import { resumeLineIdSchema, type StructuredResume } from "#packages/structured-resume/schema";

/** Whether a candidate meets one job criterion; missing evidence is `unknown`, not `not_met`. */
export const assessmentSchema = Schema.Literals(["met", "not_met", "unknown"]);

/** Whether the resume meets a criterion: met, not met or unknown. */
export type Assessment = typeof assessmentSchema.Type;

/** Assessment of one job criterion against a candidate resume. Missing evidence is `unknown`, not `not_met`. */
export const criterionAssessmentSchema = Schema.Struct({
  /** Criterion ID in the matched structured job. */
  criterionId: criterionIdSchema,
  assessment: assessmentSchema,
  /** Line IDs in the matched structured resume; empty when nothing in the resume relates. */
  resumeEvidenceIds: Schema.Array(resumeLineIdSchema),
  /** Short justification grounded in the cited evidence. */
  reason: Schema.String,
  /** Question to ask the candidate when `assessment` is "unknown". */
  followUpQuestion: Schema.optionalKey(Schema.String),
});

/** One criterion's assessment with its reason and resume evidence. */
export type CriterionAssessment = typeof criterionAssessmentSchema.Type;

/** A structured resume and a structured job to match, as of a month. */
export interface AssessCriterionsInput {
  readonly resume: StructuredResume;
  readonly job: StructuredJob;
  /** The month the resume's timeline is resolved as of, "YYYY-MM"; usually the current month. */
  readonly asOf: typeof yearMonthSchema.Type;
}
