import { and, eq } from "drizzle-orm";

import type { MarkdownWithMeta } from "@/lib/markdown";
import { db } from "@/packages/db";
import { candidates, profiles } from "@/packages/db/schema";
import type { CandidateMetadata, StructuredCandidate } from "@/packages/structured-candidate";

/** Structured candidate without its metadata, which the candidate row already holds. */
type StructuredColumn = Omit<StructuredCandidate, "metadata">;

/** The user's profile ID, inserting the profile on first use. */
export async function ensureProfile(userId: string): Promise<string> {
  // A no-op update makes RETURNING yield the existing row on conflict.
  const [row] = await db
    .insert(profiles)
    .values({ userId })
    .onConflictDoUpdate({ target: profiles.userId, set: { userId } })
    .returning({ id: profiles.id });
  if (!row) throw new Error(`Profile for user ${userId} was not returned`);
  return row.id;
}

/**
 * Inserts a candidate into the profile: resume and structured candidate.
 * Rejects an existing candidate ID.
 */
export async function insertCandidate(
  profileId: string,
  resume: MarkdownWithMeta<CandidateMetadata>,
  structured: StructuredCandidate,
): Promise<void> {
  const {
    id,
    country,
    employmentTypes = [],
    locationTypes = [],
    languages = {},
    ...meta
  } = resume.metadata;
  const structuredColumn: StructuredColumn = { lines: structured.lines, roles: structured.roles };
  try {
    await db.insert(candidates).values({
      id,
      profileId,
      markdown: resume.markdown,
      country,
      employmentTypes,
      locationTypes,
      languages,
      meta,
      structured: structuredColumn,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new Error(`Candidate ${id} already exists`);
    throw error;
  }
}

/** A candidate's source resume and metadata; undefined unless it belongs to the user. */
export async function findCandidate(
  userId: string,
  candidateId: string,
): Promise<MarkdownWithMeta<CandidateMetadata> | undefined> {
  const [row] = await db
    .select({ candidate: candidates })
    .from(candidates)
    .innerJoin(profiles, eq(profiles.id, candidates.profileId))
    .where(and(eq(profiles.userId, userId), eq(candidates.id, candidateId)));
  if (!row) return undefined;
  const { candidate } = row;
  return {
    markdown: candidate.markdown,
    metadata: {
      ...candidate.meta,
      id: candidate.id,
      ...(candidate.country !== null && { country: candidate.country }),
      ...(candidate.employmentTypes.length > 0 && { employmentTypes: candidate.employmentTypes }),
      ...(candidate.locationTypes.length > 0 && { locationTypes: candidate.locationTypes }),
      ...(Object.keys(candidate.languages).length > 0 && { languages: candidate.languages }),
    },
  };
}

// drizzle wraps driver errors in `cause`; postgres.js puts the SQLSTATE in `code`.
function isUniqueViolation(error: unknown): boolean {
  let e = error;
  while (e && typeof e === "object") {
    if ("code" in e && e.code === "23505") return true;
    e = "cause" in e ? e.cause : undefined;
  }
  return false;
}
