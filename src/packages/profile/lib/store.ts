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

/** Overwrites the profile's candidate: source resume, metadata and prepared resume. */
export async function upsertCandidate(
  profileId: string,
  resume: MarkdownWithMeta<CandidateMetadata>,
  prepared: CandidateResume,
): Promise<void> {
  getDb();
  // INSERT INTO candidates (id, profile_id, markdown, country, employment_types, location_types,
  //                         languages, meta, prepared)  -- `prepared` jsonb: new column
  //   VALUES (resume.metadata.id, $profileId, resume.markdown, ...metadata → columns,
  //           UPPER_CASE enums → lowercase, remaining metadata → meta, prepared)
  //   ON CONFLICT (profile_id) DO UPDATE SET ...  -- needs UNIQUE (profile_id), text id
  throw new Error("Not implemented");
}

/** The user's source resume and metadata; undefined without a profile or candidate. */
export async function findCandidate(
  userId: string,
): Promise<MarkdownWithMeta<CandidateMetadata> | undefined> {
  getDb();
  // SELECT c.* FROM candidates c JOIN profiles p ON p.id = c.profile_id
  //   WHERE p.user_id = $userId
  // row → { markdown, metadata: { id, ...columns → UPPER_CASE, ...meta } }
  throw new Error("Not implemented");
}
