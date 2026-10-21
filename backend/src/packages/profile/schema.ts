/**
 * Side-effect-free profile operation contracts; shared by services and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { structuredResumeSchema } from "#packages/structured-resume/schema";

/**
 * Parses candidate metadata: optional source-independent fields; other fields are stripped.
 * Enum values are snake_case; ISO codes stay as published. Vocabularies are shared with jobs.
 */
export const candidateMetadataSchema = z.object({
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

/** Caller-supplied candidate or resume ID, e.g. "local:alex-example"; nonblank. */
const idSchema = z.string().min(1).regex(/\S/);

/** Uploaded resume source: a PDF or Markdown. */
const resumeSourceSchema = z.union([
  z.object({ pdfBase64: z.base64().min(1) }),
  z.object({ markdown: z.string() }),
]);

/** User-entered candidate title; surrounding whitespace is trimmed. */
const titleSchema = z.string().trim().min(1).max(200);

/**
 * Input of Profile/createCandidate: a candidate and its root resume. The caller supplies stable
 * IDs for both; the root resume may reuse the candidate ID.
 */
export const createCandidateInputSchema = z.object({
  userId: z.string().min(1),
  candidateId: idSchema,
  resumeId: idSchema,
  title: titleSchema,
  metadata: candidateMetadataSchema,
  resume: resumeSourceSchema,
});

/** Candidate creation input, including user ownership, title and PDF or Markdown. */
export type CreateCandidateInput = z.infer<typeof createCandidateInputSchema>;

/** Acknowledges creation without waiting for resume processing. */
export const createCandidateOutputSchema = z.object({
  candidateId: z.string().min(1),
  resumeId: z.string().min(1),
});

/** Candidate creation acknowledgement, not the completed candidate. */
export type CreateCandidateOutput = z.infer<typeof createCandidateOutputSchema>;

/** Candidate lookup input; both IDs must be nonempty. */
export const getCandidateInputSchema = z.object({
  userId: z.string().min(1),
  candidateId: z.string().min(1),
});

/** Lookup input scoped to one user's candidate. */
export type GetCandidateInput = z.infer<typeof getCandidateInputSchema>;

/** Candidate listing input; the user ID must be nonempty. */
export const listCandidatesInputSchema = z.object({ userId: z.string().min(1) });

/** Listing input scoped to one user. */
export type ListCandidatesInput = z.infer<typeof listCandidatesInputSchema>;

/** Soft-deletion input; both IDs must be nonempty. */
export const deleteCandidateInputSchema = z.object({
  userId: z.string().min(1),
  candidateId: z.string().min(1),
});

/** Soft-deletion input scoped to one user's candidate. */
export type DeleteCandidateInput = z.infer<typeof deleteCandidateInputSchema>;

/** Acknowledges deletion; also returned when the candidate was already deleted. */
export const deleteCandidateOutputSchema = z.object({ candidateId: z.string().min(1) });

/** Candidate deletion acknowledgement. */
export type DeleteCandidateOutput = z.infer<typeof deleteCandidateOutputSchema>;

const resumeRefSchema = z.object({
  id: z.string().min(1),
  /** Resume it was derived from; null for the root resume. */
  parentId: z.string().min(1).nullable(),
});

/** Resume lifecycle contract; Markdown and structured resume exist only when ready. */
export const resumeSchema = z.discriminatedUnion("status", [
  resumeRefSchema.extend({ status: z.literal("processing") }),
  resumeRefSchema.extend({
    status: z.literal("ready"),
    markdown: z.string(),
    structured: structuredResumeSchema,
  }),
]);

/** One resume, processing or ready, independent of its persistence representation. */
export type Resume = z.infer<typeof resumeSchema>;

/** One candidate with its root resume, independent of its persistence representation. */
export const candidateSchema = z.object({
  id: z.string().min(1),
  title: titleSchema,
  metadata: candidateMetadataSchema,
  /** The root resume, matched against the job list. */
  resume: resumeSchema,
});

/** One candidate with its root resume, processing or ready. */
export type Candidate = z.infer<typeof candidateSchema>;

/** One listed candidate: its root resume's ID and status, no Markdown or structured resume. */
export const candidateSummarySchema = z.object({
  id: z.string().min(1),
  title: titleSchema,
  metadata: candidateMetadataSchema,
  resume: resumeRefSchema.extend({ status: z.enum(["processing", "ready"]) }),
  /** ISO 8601 creation time. */
  createdAt: z.iso.datetime({ offset: true }),
});

/** A listed candidate, independent of its persistence representation. */
export type CandidateSummary = z.infer<typeof candidateSummarySchema>;

/** The user's candidates that are not deleted, oldest first. */
export const listCandidatesOutputSchema = z.array(candidateSummarySchema);
