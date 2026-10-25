import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";

import { db } from "#packages/db";
import { profiles, resumeBuckets, resumes } from "#packages/db/schema";
import type { StructuredResume } from "#packages/structured-resume";

import {
  type createResumeInputSchema,
  type Profile,
  profileSchema,
  type Resume,
  type ResumeSummary,
} from "../schema";

/** Stored profile columns returned by profile reads and writes. */
const profileColumns = {
  country: profiles.country,
  employmentTypes: profiles.employmentTypes,
  locationTypes: profiles.locationTypes,
  languages: profiles.languages,
};

/** The user's stored profile; undefined before the user's first profile write or resume. */
export async function findProfile(userId: string): Promise<Profile | undefined> {
  const [row] = await db.select(profileColumns).from(profiles).where(eq(profiles.userId, userId));
  return row && profileSchema.parse(row);
}

/** Replaces the user's profile, inserting it on first use. */
export async function saveProfile(userId: string, profile: Profile): Promise<Profile> {
  const [row] = await db
    .insert(profiles)
    .values({ userId, ...profile })
    .onConflictDoUpdate({ target: profiles.userId, set: profile })
    .returning(profileColumns);
  if (!row) throw new Error(`Profile for user ${userId} was not returned`);
  return profileSchema.parse(row);
}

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

/** A new resume bucket and its original resume, before the resume is processed. */
type ProcessingResume = Omit<z.infer<typeof createResumeInputSchema>, "userId" | "source">;

/**
 * Inserts a resume bucket (title) with a processing original resume (facts) into the profile.
 * Returns false when either ID is taken, except by this profile's same bucket whose original
 * resume is still processing: a retried insert succeeds.
 */
export async function insertProcessingResume(
  profileId: string,
  { resumeId, title, ...facts }: ProcessingResume,
): Promise<boolean> {
  const bucketId = resumeId;
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        bucketId: resumes.bucketId,
        parentId: resumes.parentId,
        status: resumes.status,
        profileId: resumeBuckets.profileId,
      })
      .from(resumes)
      .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
      .where(eq(resumes.id, resumeId));
    if (existing) {
      return (
        existing.bucketId === bucketId &&
        existing.profileId === profileId &&
        existing.parentId === null &&
        existing.status === "processing"
      );
    }
    const inserted = await tx
      .insert(resumeBuckets)
      .values({ id: bucketId, profileId, title })
      .onConflictDoNothing({ target: resumeBuckets.id })
      .returning({ id: resumeBuckets.id });
    if (!inserted.length) return false;
    await tx.insert(resumes).values({
      id: resumeId,
      bucketId,
      parentId: null,
      status: "processing",
      ...facts,
    });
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
    .set({ status: "ready", markdown, structured })
    .where(and(eq(resumes.id, resumeId), eq(resumes.status, "processing")));
}

/** IDs of the user's profile; a subquery, so absent users match nothing. */
function profileIdsOf(userId: string) {
  return db.select({ id: profiles.id }).from(profiles).where(eq(profiles.userId, userId));
}

/** Resume columns without Markdown or structured resume. */
const resumeSummaryColumns = {
  id: resumes.id,
  title: resumeBuckets.title,
  status: resumes.status,
  country: resumes.country,
  employmentTypes: resumes.employmentTypes,
  locationTypes: resumes.locationTypes,
  languages: resumes.languages,
};

/** One owned resume; hidden when either the resume or its bucket is deleted. */
export async function findResume(userId: string, resumeId: string): Promise<Resume | undefined> {
  const [row] = await db
    .select({
      ...resumeSummaryColumns,
      markdown: resumes.markdown,
      structured: resumes.structured,
    })
    .from(resumes)
    .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
    .where(
      and(
        eq(resumes.id, resumeId),
        inArray(resumeBuckets.profileId, profileIdsOf(userId)),
        isNull(resumes.deletedAt),
        isNull(resumeBuckets.deletedAt),
      ),
    );
  if (!row) return undefined;
  const { markdown, structured, ...summary } = row;
  if (summary.status === "processing") return { ...summary, status: "processing" };
  if (markdown === null || structured === null) {
    throw new Error(`Ready resume ${summary.id} has no Markdown or structured resume`);
  }
  return { ...summary, status: "ready", markdown, structured };
}

/** Visible resumes owned by the user, oldest first, without content. */
export async function listResumes(userId: string): Promise<ResumeSummary[]> {
  const rows = await db
    .select({ ...resumeSummaryColumns, createdAt: resumes.createdAt })
    .from(resumes)
    .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
    .where(
      and(
        inArray(resumeBuckets.profileId, profileIdsOf(userId)),
        isNull(resumeBuckets.deletedAt),
        isNull(resumes.deletedAt),
      ),
    )
    .orderBy(asc(resumes.createdAt), asc(resumes.id));
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

/** Soft-deletes one owned resume; repeated deletion succeeds without changing its timestamp. */
export async function softDeleteResume(userId: string, resumeId: string): Promise<boolean> {
  const ownedBuckets = db
    .select({ id: resumeBuckets.id })
    .from(resumeBuckets)
    .where(
      and(inArray(resumeBuckets.profileId, profileIdsOf(userId)), isNull(resumeBuckets.deletedAt)),
    );
  const deleted = await db
    .update(resumes)
    .set({ deletedAt: sql`coalesce(${resumes.deletedAt}, now())` })
    .where(and(eq(resumes.id, resumeId), inArray(resumes.bucketId, ownedBuckets)))
    .returning({ id: resumes.id });
  return deleted.length > 0;
}
