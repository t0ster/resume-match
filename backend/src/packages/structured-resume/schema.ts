/**
 * Side-effect-free structured resume contracts, shared by extraction and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

/** Id of one resume segment: "L" + its 1-based position after splitting ("L1", "L2", ...). */
export type ResumeLineId = z.infer<typeof resumeLineIdSchema>;

const resumeLineIdSchema = z.templateLiteral(["L", z.number()]);

/** One line of the resume body, verbatim; the unit the matcher cites as resume evidence. */
export type ResumeLine = z.infer<typeof resumeLineSchema>;

const resumeLineSchema = z.object({ id: resumeLineIdSchema, text: z.string() });

/** One role (job) as the resume states it, located by the lines that state it. */
export type StatedRole = z.infer<typeof statedRoleSchema>;

const statedRoleSchema = z.object({
  /** Line with the role title, often a heading. */
  titleLineId: resumeLineIdSchema,
  /** Line with the role's date range; equals `titleLineId` when both are on one line. */
  dateLineId: resumeLineIdSchema,
  /** YYYY-MM for month precision, YYYY for year precision. */
  startDate: z.string(),
  /** Same format as `startDate`; null when the resume states the role is current. */
  endDate: z.string().nullable(),
  /** Precision of both dates. */
  datePrecision: z.enum(["year", "month"]),
});

/** One role with effective month bounds as of a reference month; see {@link resolveTimeline}. */
export type ResumeRole = z.infer<typeof resumeRoleSchema>;

const resumeRoleSchema = statedRoleSchema.extend({
  /** Effective start month, YYYY-MM; January for year-only dates. */
  startDate: z.string(),
  /** Effective end month, YYYY-MM, bounded by the reference month. */
  endDate: z.string(),
  /** Precision of the source dates; resolved bounds remain YYYY-MM even for year precision. */
  datePrecision: statedRoleSchema.shape.datePrecision,
  /** Inclusive calendar months between the effective bounds; approximate for year precision. */
  months: z.number(),
});

/** Work history timeline: roles in resume order and their total length. */
export type ResumeTimeline = z.infer<typeof resumeTimelineSchema>;

const resumeTimelineSchema = z.object({
  roles: z.array(resumeRoleSchema),
  /** Months covered by any role, overlapping periods counted once. */
  totalMonths: z.number(),
});

/**
 * A resume prepared for matching: numbered body lines and roles as stated. Independent of the
 * current date, so it never goes stale; durations come from {@link resolveTimeline}.
 */
export const structuredResumeSchema = z.object({
  /** Every non-empty body line in order; over-long lines are split into sentences. */
  lines: z.array(resumeLineSchema),
  /** Roles in resume order. */
  roles: z.array(statedRoleSchema),
});

/** Numbered resume lines and stated roles, independent of the current date. */
export type StructuredResume = z.infer<typeof structuredResumeSchema>;
