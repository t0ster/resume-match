/**
 * Profiles of users: one candidate per user, holding resume Markdown and candidate metadata.
 * Functions take the external user ID and create the profile on first save.
 *
 * @packageDocumentation
 */
import type { MarkdownWithMeta } from "@/lib/markdown";
import { pdfToMarkdown } from "@/packages/pdf-to-markdown";
import { type CandidateMetadata, extractCandidateResume } from "@/packages/structured-candidate";

import { ensureProfile, findCandidate, upsertCandidate } from "./lib/store";

/** Inputs of {@link saveCandidate}. */
export interface SaveCandidateInput {
  /** Candidate metadata, including the candidate ID. */
  metadata: CandidateMetadata;
  /** Resume PDF, converted to Markdown, or resume Markdown without frontmatter. */
  resume: { pdf: Uint8Array } | { markdown: string };
}

/**
 * Creates or replaces the user's candidate, creating the user's profile on first save.
 * Converts a PDF resume to Markdown and prepares it for matching (numbered lines and role
 * timeline as of the current month) before storing; nothing is stored if a step fails.
 */
export async function saveCandidate(userId: string, input: SaveCandidateInput): Promise<void> {
  // 1. Resume → Markdown.
  const markdown =
    "pdf" in input.resume ? await pdfToMarkdown(input.resume.pdf) : input.resume.markdown;
  const resume = { markdown, metadata: input.metadata };

  // 2. Markdown → prepared resume (LLM call).
  const prepared = await extractCandidateResume({ resume, asOf: currentMonth() });

  // 3. Store source and prepared resume together.
  const profileId = await ensureProfile(userId);
  await upsertCandidate(profileId, resume, prepared);
}

/** The user's candidate; undefined before the first {@link saveCandidate}. */
export async function getCandidate(
  userId: string,
): Promise<MarkdownWithMeta<CandidateMetadata> | undefined> {
  return findCandidate(userId);
}

/** Current month as "YYYY-MM", UTC. */
function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}
