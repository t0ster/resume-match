/**
 * Side-effect-free profile operation contracts; shared by services and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import {
  candidateMetadataSchema,
  structuredCandidateSchema,
} from "#packages/structured-candidate/schema";

const resumeSchema = z.union([
  z.object({ pdfBase64: z.base64().min(1) }),
  z.object({ markdown: z.string() }),
]);

/** User-entered resume title; surrounding whitespace is trimmed. */
const titleSchema = z.string().trim().min(1).max(200);

/** Input of Profile/createCandidate; the caller supplies a stable candidate ID. */
export const createCandidateInputSchema = z.object({
  userId: z.string().min(1),
  title: titleSchema,
  metadata: candidateMetadataSchema,
  resume: resumeSchema,
});

/** Candidate creation input, including user ownership, title and PDF or Markdown. */
export type CreateCandidateInput = z.infer<typeof createCandidateInputSchema>;

/** Acknowledges creation without waiting for candidate processing. */
export const createCandidateOutputSchema = z.object({ candidateId: z.string().min(1) });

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

/** Candidate lifecycle contract; resume Markdown and structured candidate exist only when ready. */
export const candidateSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("processing"),
    title: titleSchema,
    metadata: candidateMetadataSchema,
  }),
  z.object({
    status: z.literal("ready"),
    title: titleSchema,
    metadata: candidateMetadataSchema,
    markdown: z.string(),
    structured: structuredCandidateSchema,
  }),
]);

/** One candidate, processing or ready, independent of its persistence representation. */
export type Candidate = z.infer<typeof candidateSchema>;

/** One listed candidate: no resume Markdown or structured candidate. */
export const candidateSummarySchema = z.object({
  title: titleSchema,
  status: z.enum(["processing", "ready"]),
  metadata: candidateMetadataSchema,
  /** ISO 8601 creation time. */
  createdAt: z.iso.datetime({ offset: true }),
});

/** A listed candidate, independent of its persistence representation. */
export type CandidateSummary = z.infer<typeof candidateSummarySchema>;

/** The user's candidates that are not deleted, oldest first. */
export const listCandidatesOutputSchema = z.array(candidateSummarySchema);
