// PSEUDO-CODE: shows the storage structure only; queries are sketched in comments.
import type { MarkdownWithMeta } from "@/lib/markdown";
import { connectDb, type Db } from "@/packages/db";
import type { CandidateMetadata, CandidateResume } from "@/packages/structured-candidate";

let db: Db | undefined;

/** Lazily opened connection shared by the package; DATABASE_URL is read on first use. */
function getDb(): Db {
  db ??= connectDb().db;
  return db;
}

/** The user's profile ID, inserting the profile on first use. */
export async function ensureProfile(userId: string): Promise<string> {
  getDb();
  // INSERT INTO profiles (user_id) VALUES ($userId)
  //   ON CONFLICT (user_id) DO NOTHING          -- needs UNIQUE (user_id)
  // SELECT id FROM profiles WHERE user_id = $userId
  throw new Error("Not implemented");
}

/** Inserts a candidate into the profile: source resume, metadata and prepared resume. */
export async function insertCandidate(
  profileId: string,
  resume: MarkdownWithMeta<CandidateMetadata>,
  prepared: CandidateResume,
): Promise<void> {
  getDb();
  // INSERT INTO candidates (id, profile_id, markdown, country, employment_types, location_types,
  //                         languages, meta, prepared)  -- `prepared` jsonb: new column
  //   VALUES (resume.metadata.id, $profileId, resume.markdown, ...metadata → columns,
  //           UPPER_CASE enums → lowercase, remaining metadata → meta, prepared)
  //   -- id column must be text; primary key violation (23505) → "candidate ID already exists"
  throw new Error("Not implemented");
}

/** A candidate's source resume and metadata; undefined unless it belongs to the user. */
export async function findCandidate(
  userId: string,
  candidateId: string,
): Promise<MarkdownWithMeta<CandidateMetadata> | undefined> {
  getDb();
  // SELECT c.* FROM candidates c JOIN profiles p ON p.id = c.profile_id
  //   WHERE p.user_id = $userId AND c.id = $candidateId
  // row → { markdown, metadata: { id, ...columns → UPPER_CASE, ...meta } }
  throw new Error("Not implemented");
}
