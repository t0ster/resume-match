/**
 * Side-effect-free structured resume contracts, shared by extraction and HTTP clients.
 * @packageDocumentation
 */
import { Schema } from "effect";

/** Id of one resume segment: "L" + its 1-based position after splitting ("L1", "L2", ...). */
export type ResumeLineId = typeof resumeLineIdSchema.Type;

const resumeLineIdSchema = Schema.TemplateLiteral(["L", Schema.Number]);

/** One line of the resume body, verbatim; the unit the matcher cites as resume evidence. */
export type ResumeLine = typeof resumeLineSchema.Type;

const resumeLineSchema = Schema.Struct({ id: resumeLineIdSchema, text: Schema.String });

/** One role (job) as the resume states it, located by the lines that state it. */
export type StatedRole = typeof statedRoleSchema.Type;

const statedRoleSchema = Schema.Struct({
  /** Line with the role title, often a heading. */
  titleLineId: resumeLineIdSchema,
  /** Line with the role's date range; equals `titleLineId` when both are on one line. */
  dateLineId: resumeLineIdSchema,
  /** YYYY-MM for month precision, YYYY for year precision. */
  startDate: Schema.String,
  /** Same format as `startDate`; null when the resume states the role is current. */
  endDate: Schema.NullOr(Schema.String),
  /** Precision of both dates. */
  datePrecision: Schema.Literals(["year", "month"]),
});

/** One role with effective month bounds as of a reference month; see {@link resolveTimeline}. */
export type ResumeRole = typeof resumeRoleSchema.Type;

const resumeRoleSchema = Schema.Struct({
  ...statedRoleSchema.fields,
  /** Effective start month, YYYY-MM; January for year-only dates. */
  startDate: Schema.String,
  /** Effective end month, YYYY-MM, bounded by the reference month. */
  endDate: Schema.String,
  /** Precision of the source dates; resolved bounds remain YYYY-MM even for year precision. */
  datePrecision: statedRoleSchema.fields.datePrecision,
  /** Inclusive calendar months between the effective bounds; approximate for year precision. */
  months: Schema.Number,
});

/** Work history timeline: roles in resume order and their total length. */
export type ResumeTimeline = typeof resumeTimelineSchema.Type;

const resumeTimelineSchema = Schema.Struct({
  roles: Schema.Array(resumeRoleSchema),
  /** Months covered by any role, overlapping periods counted once. */
  totalMonths: Schema.Number,
});

/**
 * A resume prepared for matching: numbered body lines and roles as stated. Independent of the
 * current date, so it never goes stale; durations come from {@link resolveTimeline}.
 */
export const structuredResumeSchema = Schema.Struct({
  /** Every non-empty body line in order; over-long lines are split into sentences. */
  lines: Schema.Array(resumeLineSchema),
  /** Roles in resume order. */
  roles: Schema.Array(statedRoleSchema),
});

/** Numbered resume lines and stated roles, independent of the current date. */
export type StructuredResume = typeof structuredResumeSchema.Type;
