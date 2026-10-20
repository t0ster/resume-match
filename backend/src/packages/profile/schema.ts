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

/** Input of Profile/createCandidate; the caller supplies a stable candidate ID. */
export const createCandidateInputSchema = z.object({
  userId: z.string().min(1),
  metadata: candidateMetadataSchema,
  resume: resumeSchema,
});

/** Candidate creation input, including user ownership and PDF or Markdown. */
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

/** Candidate lifecycle contract; resume Markdown and structured candidate exist only when ready. */
export const candidateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("processing"), metadata: candidateMetadataSchema }),
  z.object({
    status: z.literal("ready"),
    metadata: candidateMetadataSchema,
    markdown: z.string(),
    structured: structuredCandidateSchema,
  }),
]);

/** One candidate, processing or ready, independent of its persistence representation. */
export type Candidate = z.infer<typeof candidateSchema>;
