import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { db } from "#packages/db";
import { profiles, resumeBuckets, resumes } from "#packages/db/schema";
import type { StructuredResume } from "#packages/structured-resume";

import type { CreateResumeBucketInput, Resume, ResumeBucket, ResumeBucketSummary } from "../schema";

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
type ProcessingResumeBucket = Omit<CreateResumeBucketInput, "userId" | "source">;

/**
 * Inserts a resume bucket (title) with a processing original resume (facts) into the profile.
 * Returns false when either ID is taken, except by this profile's same bucket whose original
 * resume is still processing: a retried insert succeeds.
 */
export async function insertProcessingResumeBucket(
  profileId: string,
  {
    bucketId,
    resumeId,
    title,
    country,
    employmentTypes = [],
    locationTypes = [],
    languages = {},
  }: ProcessingResumeBucket,
): Promise<boolean> {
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
      country,
      employmentTypes,
      locationTypes,
      languages,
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

type ResumeRow = typeof resumes.$inferSelect;

function summaryOf(resume: ResumeRow) {
  const { id, parentId, status, country, employmentTypes, locationTypes, languages } = resume;
  return { id, parentId, status, country, employmentTypes, locationTypes, languages };
}

function resumeOf(row: ResumeRow): Resume {
  const summary = summaryOf(row);
  if (summary.status === "processing") return { ...summary, status: "processing" };
  const { markdown, structured } = row;
  if (markdown === null || structured === null) {
    throw new Error(`Ready resume ${row.id} has no Markdown or structured resume`);
  }
  return {
    ...summary,
    status: "ready",
    markdown,
    structured: { lines: structured.lines, roles: structured.roles },
  };
}

/** Joins each resume bucket to its original resume. */
const originalResume = and(eq(resumes.bucketId, resumeBuckets.id), isNull(resumes.parentId));

/** A resume bucket with its original resume; undefined unless it belongs to the user and is not deleted. */
export async function findResumeBucket(
  userId: string,
  bucketId: string,
): Promise<ResumeBucket | undefined> {
  const [row] = await db
    .select()
    .from(resumeBuckets)
    .innerJoin(resumes, originalResume)
    .where(
      and(
        eq(resumeBuckets.id, bucketId),
        inArray(resumeBuckets.profileId, profileIdsOf(userId)),
        isNull(resumeBuckets.deletedAt),
      ),
    );
  if (!row) return undefined;
  const { resume_buckets: bucket } = row;
  return { id: bucket.id, title: bucket.title, original: resumeOf(row.resumes) };
}

/** The user's resume buckets that are not deleted, oldest first; empty for an unknown user. */
export async function listResumeBuckets(userId: string): Promise<ResumeBucketSummary[]> {
  const rows = await db
    .select({
      bucket: resumeBuckets,
      original: {
        id: resumes.id,
        parentId: resumes.parentId,
        status: resumes.status,
        country: resumes.country,
        employmentTypes: resumes.employmentTypes,
        locationTypes: resumes.locationTypes,
        languages: resumes.languages,
      },
    })
    .from(resumeBuckets)
    .innerJoin(resumes, originalResume)
    .where(
      and(inArray(resumeBuckets.profileId, profileIdsOf(userId)), isNull(resumeBuckets.deletedAt)),
    )
    .orderBy(asc(resumeBuckets.createdAt), asc(resumeBuckets.id));
  return rows.map(({ bucket, original }) => ({
    id: bucket.id,
    title: bucket.title,
    original,
    createdAt: bucket.createdAt.toISOString(),
  }));
}

/**
 * Soft-deletes the user's resume bucket, keeping the first deletion time. Returns false unless the
 * bucket belongs to the user; deleting a deleted bucket returns true.
 */
export async function softDeleteResumeBucket(userId: string, bucketId: string): Promise<boolean> {
  const deleted = await db
    .update(resumeBuckets)
    .set({ deletedAt: sql`coalesce(${resumeBuckets.deletedAt}, now())` })
    .where(
      and(eq(resumeBuckets.id, bucketId), inArray(resumeBuckets.profileId, profileIdsOf(userId))),
    )
    .returning({ id: resumeBuckets.id });
  return deleted.length > 0;
}
