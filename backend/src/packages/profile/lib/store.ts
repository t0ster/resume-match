import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { db } from "#packages/db";
import { candidates, profiles, resumes } from "#packages/db/schema";
import type { StructuredResume } from "#packages/structured-resume";

import type { Candidate, CandidateMetadata, CandidateSummary, Resume } from "../schema";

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

/** A new candidate and its root resume, before the resume is processed. */
interface ProcessingCandidate {
  candidateId: string;
  resumeId: string;
  title: string;
  metadata: CandidateMetadata;
}

/**
 * Inserts a candidate (title and metadata) with a processing root resume into the profile.
 * Returns false when either ID is taken, except by this profile's same candidate whose root
 * resume is still processing: a retried insert succeeds.
 */
export async function insertProcessingCandidate(
  profileId: string,
  { candidateId, resumeId, title, metadata }: ProcessingCandidate,
): Promise<boolean> {
  const { country, employmentTypes = [], locationTypes = [], languages = {} } = metadata;
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        candidateId: resumes.candidateId,
        parentId: resumes.parentId,
        status: resumes.status,
        profileId: candidates.profileId,
      })
      .from(resumes)
      .innerJoin(candidates, eq(candidates.id, resumes.candidateId))
      .where(eq(resumes.id, resumeId));
    if (existing) {
      return (
        existing.candidateId === candidateId &&
        existing.profileId === profileId &&
        existing.parentId === null &&
        existing.status === "processing"
      );
    }
    const inserted = await tx
      .insert(candidates)
      .values({
        id: candidateId,
        profileId,
        title,
        country,
        employmentTypes,
        locationTypes,
        languages,
      })
      .onConflictDoNothing({ target: candidates.id })
      .returning({ id: candidates.id });
    if (!inserted.length) return false;
    await tx
      .insert(resumes)
      .values({ id: resumeId, candidateId, parentId: null, status: "processing" });
    return true;
  });
}

/** Stores a processing resume's Markdown and structured resume; marks it ready. */
export async function completeResume(
  resumeId: string,
  markdown: string,
  structured: StructuredResume,
): Promise<void> {
  await db
    .update(resumes)
    .set({
      status: "ready",
      markdown,
      structured: { lines: structured.lines, roles: structured.roles },
    })
    .where(and(eq(resumes.id, resumeId), eq(resumes.status, "processing")));
}

/** IDs of the user's profile; a subquery, so absent users match nothing. */
function profileIdsOf(userId: string) {
  return db.select({ id: profiles.id }).from(profiles).where(eq(profiles.userId, userId));
}

type CandidateRow = typeof candidates.$inferSelect;
type ResumeRow = typeof resumes.$inferSelect;

function metadataOf(candidate: CandidateRow): CandidateMetadata {
  return {
    country: candidate.country ?? undefined,
    employmentTypes: candidate.employmentTypes,
    locationTypes: candidate.locationTypes,
    languages: candidate.languages,
  };
}

function resumeOf(resume: ResumeRow): Resume {
  const { id, parentId } = resume;
  if (resume.status === "processing") return { id, parentId, status: "processing" };
  const { markdown, structured } = resume;
  if (markdown === null || structured === null) {
    throw new Error(`Ready resume ${id} has no Markdown or structured resume`);
  }
  return {
    id,
    parentId,
    status: "ready",
    markdown,
    structured: { lines: structured.lines, roles: structured.roles },
  };
}

/** Joins each candidate to its root resume. */
const rootResume = and(eq(resumes.candidateId, candidates.id), isNull(resumes.parentId));

/** A candidate with its root resume; undefined unless it belongs to the user and is not deleted. */
export async function findCandidate(
  userId: string,
  candidateId: string,
): Promise<Candidate | undefined> {
  const [row] = await db
    .select()
    .from(candidates)
    .innerJoin(resumes, rootResume)
    .where(
      and(
        eq(candidates.id, candidateId),
        inArray(candidates.profileId, profileIdsOf(userId)),
        isNull(candidates.deletedAt),
      ),
    );
  if (!row) return undefined;
  const { candidates: candidate } = row;
  return {
    id: candidate.id,
    title: candidate.title,
    metadata: metadataOf(candidate),
    resume: resumeOf(row.resumes),
  };
}

/** The user's candidates that are not deleted, oldest first; empty for an unknown user. */
export async function listCandidates(userId: string): Promise<CandidateSummary[]> {
  const rows = await db
    .select({
      candidate: candidates,
      resume: { id: resumes.id, parentId: resumes.parentId, status: resumes.status },
    })
    .from(candidates)
    .innerJoin(resumes, rootResume)
    .where(and(inArray(candidates.profileId, profileIdsOf(userId)), isNull(candidates.deletedAt)))
    .orderBy(asc(candidates.createdAt), asc(candidates.id));
  return rows.map(({ candidate, resume }) => ({
    id: candidate.id,
    title: candidate.title,
    metadata: metadataOf(candidate),
    resume,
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
