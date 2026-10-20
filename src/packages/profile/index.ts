/**
 * Profiles of users: a user's candidates, each holding resume Markdown and candidate metadata.
 * Candidates are created, never updated. Functions take the external user ID; the profile is
 * created with the user's first candidate.
 *
 * @packageDocumentation
 */
import type { MarkdownWithMeta } from "@/lib/markdown";
import { pdfToMarkdown } from "@/packages/pdf-to-markdown";
import { type CandidateMetadata, extractCandidateResume } from "@/packages/structured-candidate";

import { ensureProfile, findCandidate, insertCandidate } from "./lib/store";

/** Inputs of {@link createCandidate}. */
export interface CreateCandidateInput {
  /** Candidate metadata, including the candidate ID; stored as given. */
  metadata: CandidateMetadata;
  /** Resume PDF, converted to Markdown, or resume Markdown without frontmatter. */
  resume: { pdf: Uint8Array } | { markdown: string };
}

/**
 * Creates a candidate for the user, and the user's profile with the first one. Rejects an
 * existing candidate ID. Converts a PDF resume to Markdown and prepares it for
 * matching (numbered lines and stated roles) before storing; nothing is stored if a step fails.
 */
export async function createCandidate(userId: string, input: CreateCandidateInput): Promise<void> {
  // 1. Resume → Markdown.
  const markdown =
    "pdf" in input.resume ? await pdfToMarkdown(input.resume.pdf) : input.resume.markdown;
  const resume = { markdown, metadata: input.metadata };

  // 2. Markdown → prepared resume (LLM call).
  const prepared = await extractCandidateResume(resume);

  // 3. Store source and prepared resume together.
  const profileId = await ensureProfile(userId);
  await insertCandidate(profileId, resume, prepared);
}

/** One of the user's candidates; undefined when the user has no candidate with that ID. */
export async function getCandidate(
  userId: string,
  candidateId: string,
): Promise<MarkdownWithMeta<CandidateMetadata> | undefined> {
  return findCandidate(userId, candidateId);
}
