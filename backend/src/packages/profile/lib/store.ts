import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";

import { db } from "#packages/db";
import { profiles, resumeVersions, resumes } from "#packages/db/schema";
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

/** A new resume and its original version, before the version is processed. */
type ProcessingResume = Omit<z.infer<typeof createResumeInputSchema>, "userId" | "source">;

/**
 * Inserts a resume (title) with a processing original version into the profile; the version
 * reuses the resume ID. Returns false when either ID is taken, except by this profile's same
 * resume whose original version is still processing: a retried insert succeeds.
 */
export async function insertProcessingResume(
  profileId: string,
  { resumeId, title }: ProcessingResume,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        resumeId: resumeVersions.resumeId,
        parentId: resumeVersions.parentId,
        status: resumeVersions.status,
        profileId: resumes.profileId,
      })
      .from(resumeVersions)
      .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
      .where(eq(resumeVersions.id, resumeId));
    if (existing) {
      return (
        existing.resumeId === resumeId &&
        existing.profileId === profileId &&
        existing.parentId === null &&
        existing.status === "processing"
      );
    }
    const inserted = await tx
      .insert(resumes)
      .values({ id: resumeId, profileId, title })
      .onConflictDoNothing({ target: resumes.id })
      .returning({ id: resumes.id });
    if (!inserted.length) return false;
    await tx
      .insert(resumeVersions)
      .values({ id: resumeId, resumeId, parentId: null, status: "processing" });
    return true;
  });
}

/** Stores a processing resume version's Markdown and structured resume; marks it ready. */
export async function completeResumeVersion(
  resumeVersionId: string,
  markdown: string,
  structured: StructuredResume,
): Promise<void> {
  await db
    .update(resumeVersions)
    .set({ status: "ready", markdown, structured })
    .where(and(eq(resumeVersions.id, resumeVersionId), eq(resumeVersions.status, "processing")));
}

/** IDs of the user's profile; a subquery, so absent users match nothing. */
function profileIdsOf(userId: string) {
  return db.select({ id: profiles.id }).from(profiles).where(eq(profiles.userId, userId));
}

/** Resume columns without Markdown or structured resume; the status is its original version's. */
const resumeSummaryColumns = {
  id: resumes.id,
  title: resumes.title,
  createdAt: resumes.createdAt,
  status: resumeVersions.status,
};

/** Joins a resume to its original version. */
const originalVersion = and(
  eq(resumeVersions.resumeId, resumes.id),
  isNull(resumeVersions.parentId),
);

/** The user's resumes that are not deleted. */
const ownedBy = (userId: string) =>
  and(inArray(resumes.profileId, profileIdsOf(userId)), isNull(resumes.deletedAt));

/** One owned resume that is not deleted. */
export async function findResume(userId: string, resumeId: string): Promise<Resume | undefined> {
  const [row] = await db
    .select({
      ...resumeSummaryColumns,
      markdown: resumeVersions.markdown,
      structured: resumeVersions.structured,
    })
    .from(resumes)
    .innerJoin(resumeVersions, originalVersion)
    .where(and(eq(resumes.id, resumeId), ownedBy(userId)));
  if (!row) return undefined;
  const { markdown, structured, createdAt, ...rest } = row;
  const summary = { ...rest, createdAt: createdAt.toISOString() };
  if (summary.status === "processing") return { ...summary, status: "processing" };
  if (markdown === null || structured === null) {
    throw new Error(`Ready resume ${summary.id} has no Markdown or structured resume`);
  }
  return { ...summary, status: "ready", markdown, structured };
}

/** Visible resumes owned by the user, oldest first, without content. */
export async function listResumes(userId: string): Promise<ResumeSummary[]> {
  const rows = await db
    .select(resumeSummaryColumns)
    .from(resumes)
    .innerJoin(resumeVersions, originalVersion)
    .where(ownedBy(userId))
    .orderBy(asc(resumes.createdAt), asc(resumes.id));
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

/**
 * Soft-deletes one owned resume; repeated deletion succeeds without changing its timestamp. Its
 * matches stop being read; the user's job list and triage are kept.
 */
export async function softDeleteResume(userId: string, resumeId: string): Promise<boolean> {
  const deleted = await db
    .update(resumes)
    .set({ deletedAt: sql`coalesce(${resumes.deletedAt}, now())` })
    .where(and(eq(resumes.id, resumeId), inArray(resumes.profileId, profileIdsOf(userId))))
    .returning({ id: resumes.id });
  return deleted.length > 0;
}
