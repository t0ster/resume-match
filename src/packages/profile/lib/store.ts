import { and, eq } from "drizzle-orm";

import { db } from "@/packages/db";
import { candidates, profiles } from "@/packages/db/schema";
import type { CandidateMetadata, StructuredCandidate } from "@/packages/structured-candidate";

/** A stored candidate: resume Markdown and structured candidate only once ready. */
export type Candidate =
  | { status: "processing"; metadata: CandidateMetadata }
  | {
      status: "ready";
      metadata: CandidateMetadata;
      markdown: string;
      structured: StructuredCandidate;
    };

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
 * Inserts a processing candidate (metadata only) into the profile. Returns false when the ID is
 * taken, except by this profile's still-processing candidate: a retried insert succeeds.
 */
export async function insertProcessingCandidate(
  profileId: string,
  metadata: CandidateMetadata,
): Promise<boolean> {
  const { id, country, employmentTypes = [], locationTypes = [], languages = {} } = metadata;
  const inserted = await db
    .insert(candidates)
    .values({
      id,
      profileId,
      status: "processing",
      country,
      employmentTypes,
      locationTypes,
      languages,
    })
    .onConflictDoNothing({ target: candidates.id })
    .returning({ id: candidates.id });
  if (inserted.length) return true;
  const [existing] = await db
    .select({ profileId: candidates.profileId, status: candidates.status })
    .from(candidates)
    .where(eq(candidates.id, id));
  return existing?.profileId === profileId && existing.status === "processing";
}

/** Stores a processing candidate's resume Markdown and structured candidate; marks it ready. */
export async function completeCandidate(
  candidateId: string,
  markdown: string,
  structured: StructuredCandidate,
): Promise<void> {
  await db
    .update(candidates)
    .set({
      status: "ready",
      markdown,
      structured: { lines: structured.lines, roles: structured.roles },
    })
    .where(and(eq(candidates.id, candidateId), eq(candidates.status, "processing")));
}

/** A candidate; undefined unless it belongs to the user. */
export async function findCandidate(
  userId: string,
  candidateId: string,
): Promise<Candidate | undefined> {
  const [row] = await db
    .select({ candidate: candidates })
    .from(candidates)
    .innerJoin(profiles, eq(profiles.id, candidates.profileId))
    .where(and(eq(profiles.userId, userId), eq(candidates.id, candidateId)));
  if (!row) return undefined;
  const { candidate } = row;
  const metadata: CandidateMetadata = {
    id: candidate.id,
    country: candidate.country ?? undefined,
    employmentTypes: candidate.employmentTypes,
    locationTypes: candidate.locationTypes,
    languages: candidate.languages,
  };
  if (candidate.status === "processing") return { status: "processing", metadata };
  const { markdown, structured } = candidate;
  if (markdown === null || structured === null) {
    throw new Error(`Ready candidate ${candidate.id} has no Markdown or structured candidate`);
  }
  return {
    status: "ready",
    metadata,
    markdown,
    structured: { metadata, lines: structured.lines, roles: structured.roles },
  };
}
