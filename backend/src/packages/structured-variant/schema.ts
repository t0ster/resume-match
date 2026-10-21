/**
 * Side-effect-free structured variant contracts, shared by extraction and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

/** Id of one resume segment: "L" + its 1-based position after splitting ("L1", "L2", ...). */
export type ResumeLineId = `L${number}`;

/** One line of the resume body, verbatim; the unit the matcher cites as resume evidence. */
export interface ResumeLine {
  id: ResumeLineId;
  text: string;
}

/** One role (job) as the resume states it, located by the lines that state it. */
export interface StatedRole {
  /** Line with the role title, often a heading. */
  titleLineId: ResumeLineId;
  /** Line with the role's date range; equals `titleLineId` when both are on one line. */
  dateLineId: ResumeLineId;
  /** YYYY-MM for month precision, YYYY for year precision. */
  startDate: string;
  /** Same format as `startDate`; null when the resume states the role is current. */
  endDate: string | null;
  /** Precision of both dates. */
  datePrecision: "year" | "month";
}

/** One role with effective month bounds as of a reference month; see {@link resolveTimeline}. */
export interface ResumeRole {
  /** Line with the role title, often a heading. */
  titleLineId: ResumeLineId;
  /** Line with the role's date range; equals `titleLineId` when both are on one line. */
  dateLineId: ResumeLineId;
  /** Effective start month, YYYY-MM; January for year-only dates. */
  startDate: string;
  /** Effective end month, YYYY-MM, bounded by the reference month. */
  endDate: string;
  /** Precision of the source dates; resolved bounds remain YYYY-MM even for year precision. */
  datePrecision: "year" | "month";
  /** Inclusive calendar months between the effective bounds; approximate for year precision. */
  months: number;
}

/** Work history timeline: roles in resume order and their total length. */
export interface ResumeTimeline {
  roles: ResumeRole[];
  /** Months covered by any role, overlapping periods counted once. */
  totalMonths: number;
}

/**
 * A resume variant prepared for matching: numbered body lines and roles as stated. Independent of the
 * current date, so it never goes stale; durations come from {@link resolveTimeline}.
 */
export interface StructuredVariant {
  /** Every non-empty body line in order; over-long lines are split into sentences. */
  lines: ResumeLine[];
  /** Roles in resume order. */
  roles: StatedRole[];
}

/** Validates a structured variant returned across a serialized interface. */
export const structuredVariantSchema: z.ZodType<StructuredVariant> = z.object({
  lines: z.array(z.object({ id: z.templateLiteral(["L", z.number()]), text: z.string() })),
  roles: z.array(
    z.object({
      titleLineId: z.templateLiteral(["L", z.number()]),
      dateLineId: z.templateLiteral(["L", z.number()]),
      startDate: z.string(),
      endDate: z.string().nullable(),
      datePrecision: z.enum(["year", "month"]),
    }),
  ),
});
