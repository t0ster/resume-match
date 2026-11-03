/**
 * Side-effect-free structured resume contracts, shared by extraction and HTTP clients.
 * @packageDocumentation
 */
import { Schema } from "effect";

import { yearMonthSchema } from "#lib/dates";

/** Id of one resume segment: "L" + its 1-based position after splitting ("L1", "L2", ...). */
export type ResumeLineId = typeof resumeLineIdSchema.Type;

/** Resume line ID schema: "L" followed by a positive integer without leading zeros. */
export const resumeLineIdSchema = Schema.TemplateLiteral(["L", Schema.Number])
  .check(Schema.isPattern(/^L[1-9]\d*$/))
  .pipe(Schema.brand("ResumeLineId"));

/** One line of the resume body, verbatim; the unit the matcher cites as resume evidence. */
export type ResumeLine = typeof resumeLineSchema.Type;

const resumeLineSchema = Schema.Struct({ id: resumeLineIdSchema, text: Schema.String });

const yearSchema = Schema.String.check(Schema.isPattern(/^\d{4}$/));

const roleLineFields = {
  /** Line with the role title, often a heading. */
  titleLineId: resumeLineIdSchema,
  /** Line with the role's date range; equals `titleLineId` when both are on one line. */
  dateLineId: resumeLineIdSchema,
};

/** Precision of a stated role's dates. */
const datePrecisionSchema = Schema.Literals(["year", "month"]);

/**
 * One role (job) as the resume states it, located by the lines that state it; both dates are
 * YYYY-MM for month precision and YYYY for year precision. `endDate` is null when the resume states
 * the role is current. Date order is checked by the extractor.
 */
export const statedRoleSchema = Schema.Union([
  Schema.Struct({
    ...roleLineFields,
    datePrecision: Schema.Literal("month"),
    startDate: yearMonthSchema,
    endDate: Schema.NullOr(yearMonthSchema),
  }),
  Schema.Struct({
    ...roleLineFields,
    datePrecision: Schema.Literal("year"),
    startDate: yearSchema,
    endDate: Schema.NullOr(yearSchema),
  }),
]);

/** One role as the resume states it, with its stated dates. */
export type StatedRole = typeof statedRoleSchema.Type;

/**
 * One role with effective month bounds as of a reference month; see
 * {@link ./timeline.ts | resolveTimeline}.
 */
export type ResumeRole = typeof resumeRoleSchema.Type;

const resumeRoleSchema = Schema.Struct({
  ...roleLineFields,
  /** Effective start month, YYYY-MM; January for year-only dates. */
  startDate: yearMonthSchema,
  /** Effective end month, YYYY-MM, bounded by the reference month. */
  endDate: yearMonthSchema,
  /** Precision of the source dates; resolved bounds remain YYYY-MM even for year precision. */
  datePrecision: datePrecisionSchema,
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
 * current date, so it never goes stale; durations come from
 * {@link ./timeline.ts | resolveTimeline}.
 */
export const structuredResumeSchema = Schema.Struct({
  /** Every non-empty body line in order; over-long lines are split into sentences. */
  lines: Schema.Array(resumeLineSchema),
  /** Roles in resume order. */
  roles: Schema.Array(statedRoleSchema),
});

/** Numbered resume lines and stated roles, independent of the current date. */
export type StructuredResume = typeof structuredResumeSchema.Type;
