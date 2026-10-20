import { and, eq } from "drizzle-orm";

import type { MarkdownWithMeta } from "@/lib/markdown";
import { connectDb, type Db } from "@/packages/db";
import { candidates, profiles } from "@/packages/db/schema";
import type { CandidateMetadata, CandidateResume } from "@/packages/structured-candidate";

/** Prepared resume without its metadata, which the candidate row already holds. */
type PreparedColumn = Omit<CandidateResume, "metadata">;

let db: Db | undefined;

/** Lazily opened connection shared by the package; DATABASE_URL is read on first use. */
function getDb(): Db {
  db ??= connectDb().db;
  return db;
}

/** The user's profile ID, inserting the profile on first use. */
export async function ensureProfile(userId: string): Promise<string> {
  // A no-op update makes RETURNING yield the existing row on conflict.
  const [row] = await getDb()
    .insert(profiles)
    .values({ userId })
    .onConflictDoUpdate({ target: profiles.userId, set: { userId } })
    .returning({ id: profiles.id });
  if (!row) throw new Error(`Profile for user ${userId} was not returned`);
  return row.id;
}

/**
 * Inserts a candidate into the profile: source resume, metadata and prepared resume.
 * Rejects an existing candidate ID.
 */
export async function insertCandidate(
  profileId: string,
  resume: MarkdownWithMeta<CandidateMetadata>,
  prepared: CandidateResume,
): Promise<void> {
  const { id, ...meta } = resume.metadata;
  const preparedColumn: PreparedColumn = { lines: prepared.lines, roles: prepared.roles };
  try {
    await getDb().insert(candidates).values({
      id,
      profileId,
      markdown: resume.markdown,
      meta,
      prepared: preparedColumn,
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
  const [row] = await getDb()
    .select({ candidate: candidates })
    .from(candidates)
    .innerJoin(profiles, eq(profiles.id, candidates.profileId))
    .where(and(eq(profiles.userId, userId), eq(candidates.id, candidateId)));
  if (!row) return undefined;
  const { candidate } = row;
  return { markdown: candidate.markdown, metadata: { ...candidate.meta, id: candidate.id } };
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
