/**
 * Profiles of users: one candidate per user, holding resume Markdown and candidate metadata.
 * Functions take the external user ID and create the profile on first save.
 *
 * @packageDocumentation
 */
import type { MarkdownWithMeta } from "@/lib/markdown";
import type { CandidateMetadata } from "@/packages/structured-candidate";

/** Inputs of {@link saveCandidate}. */
export interface SaveCandidateInput {
  /** Resume PDF, converted to Markdown, or resume Markdown without frontmatter. */
  resume: { pdf: Uint8Array } | { markdown: string };
  /** Candidate metadata; the candidate ID is assigned by the profile. */
  metadata: Omit<CandidateMetadata, "id">;
}

/**
 * Creates or replaces the user's candidate, creating the user's profile on first save.
 * Replacing keeps the candidate ID.
 */
export async function saveCandidate(userId: string, input: SaveCandidateInput): Promise<void> {
  throw new Error("Not implemented");
}

/** The user's candidate; undefined before the first {@link saveCandidate}. */
export async function getCandidate(
  userId: string,
): Promise<MarkdownWithMeta<CandidateMetadata> | undefined> {
  throw new Error("Not implemented");
}
