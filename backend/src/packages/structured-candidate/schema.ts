/**
 * Side-effect-free structured candidate contracts, shared by extraction and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

/** Id of one resume segment: "L" + its 1-based position after splitting ("L1", "L2", ...). */
export type ResumeLineId = `L${number}`;

/** One line of the resume body, verbatim; the unit the matcher cites as candidate evidence. */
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
 * Parses candidate metadata: required nonblank ID, plus optional source-independent fields;
 * other fields are stripped. Enum values are snake_case; ISO codes stay as published.
 * Vocabularies are shared with job metadata.
 */
export const candidateMetadataSchema = z.object({
  /** Stable candidate ID, e.g. "local:alex-example". */
  id: z.string().min(1).regex(/\S/),
  /** Country of residence: ISO 3166-1 alpha-2, e.g. "UA". */
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  /** Employment types the candidate accepts; schema.org JobPosting `employmentType`, snake_case. */
  employmentTypes: z
    .array(
      z.enum([
        "full_time",
        "part_time",
        "contractor",
        "temporary",
        "intern",
        "volunteer",
        "per_diem",
        "other",
      ]),
    )
    .optional(),
  /** Work arrangements the candidate accepts; "telecommute" is remote. */
  locationTypes: z.array(z.enum(["telecommute", "onsite", "hybrid"])).optional(),
  /** Level per ISO 639-1 code: CEFR level or native speaker, e.g. { uk: "native", en: "c1" }. */
  languages: z
    .record(z.string().length(2), z.enum(["a1", "a2", "b1", "b2", "c1", "c2", "native"]))
    .optional(),
});

/** Candidate metadata inferred from `candidateMetadataSchema`. */
export type CandidateMetadata = z.infer<typeof candidateMetadataSchema>;

/**
 * A resume prepared for matching: metadata, numbered body lines and roles as stated. Independent
 * of the current date, so it never goes stale; durations come from {@link resolveTimeline}.
 */
export interface StructuredCandidate {
  /** Candidate metadata, including its required candidate ID, passed through unchanged. */
  metadata: CandidateMetadata;
  /** Every non-empty body line in order; over-long lines are split into sentences. */
  lines: ResumeLine[];
  /** Roles in resume order. */
  roles: StatedRole[];
}

/** Validates a structured candidate returned across a serialized interface. */
export const structuredCandidateSchema: z.ZodType<StructuredCandidate> = z.object({
  metadata: candidateMetadataSchema,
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
