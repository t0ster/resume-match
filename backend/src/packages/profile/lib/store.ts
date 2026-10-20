import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { db } from "#packages/db";
import { candidates, profiles } from "#packages/db/schema";
import type { CandidateMetadata, StructuredCandidate } from "#packages/structured-candidate";

import type { Candidate, CandidateSummary } from "../schema";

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
 * Inserts a processing candidate (title and metadata only) into the profile. Returns false when
 * the ID is taken, except by this profile's still-processing candidate: a retried insert succeeds.
 */
export async function insertProcessingCandidate(
  profileId: string,
  title: string,
  metadata: CandidateMetadata,
): Promise<boolean> {
  const { id, country, employmentTypes = [], locationTypes = [], languages = {} } = metadata;
  const inserted = await db
    .insert(candidates)
    .values({
      id,
      profileId,
      title,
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

/** IDs of the user's profile; a subquery, so absent users match nothing. */
function profileIdsOf(userId: string) {
  return db.select({ id: profiles.id }).from(profiles).where(eq(profiles.userId, userId));
}

type CandidateRow = typeof candidates.$inferSelect;

function metadataOf(candidate: CandidateRow): CandidateMetadata {
  return {
    id: candidate.id,
    country: candidate.country ?? undefined,
    employmentTypes: candidate.employmentTypes,
    locationTypes: candidate.locationTypes,
    languages: candidate.languages,
  };
}

/** A candidate; undefined unless it belongs to the user and is not deleted. */
export async function findCandidate(
  userId: string,
  candidateId: string,
): Promise<Candidate | undefined> {
  const [candidate] = await db
    .select()
    .from(candidates)
    .where(
      and(
        eq(candidates.id, candidateId),
        inArray(candidates.profileId, profileIdsOf(userId)),
        isNull(candidates.deletedAt),
      ),
    );
  if (!candidate) return undefined;
  const { title } = candidate;
  const metadata = metadataOf(candidate);
  if (candidate.status === "processing") return { status: "processing", title, metadata };
  const { markdown, structured } = candidate;
  if (markdown === null || structured === null) {
    throw new Error(`Ready candidate ${candidate.id} has no Markdown or structured candidate`);
  }
  return {
    status: "ready",
    title,
    metadata,
    markdown,
    structured: { metadata, lines: structured.lines, roles: structured.roles },
  };
}

/** The user's candidates that are not deleted, oldest first; empty for an unknown user. */
export async function listCandidates(userId: string): Promise<CandidateSummary[]> {
  const rows = await db
    .select()
    .from(candidates)
    .where(and(inArray(candidates.profileId, profileIdsOf(userId)), isNull(candidates.deletedAt)))
    .orderBy(asc(candidates.createdAt), asc(candidates.id));
  return rows.map((candidate) => ({
    title: candidate.title,
    status: candidate.status,
    metadata: metadataOf(candidate),
    createdAt: candidate.createdAt.toISOString(),
  }));
}

/**
 * Soft-deletes the user's candidate, keeping the first deletion time. Returns false unless the
 * candidate belongs to the user; deleting a deleted candidate returns true.
 */
export async function softDeleteCandidate(userId: string, candidateId: string): Promise<boolean> {
  const deleted = await db
    .update(candidates)
    .set({ deletedAt: sql`coalesce(${candidates.deletedAt}, now())` })
    .where(and(eq(candidates.id, candidateId), inArray(candidates.profileId, profileIdsOf(userId))))
    .returning({ id: candidates.id });
  return deleted.length > 0;
}
