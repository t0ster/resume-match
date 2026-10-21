import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { db } from "#packages/db";
import { profiles, resumes, resumeVariants } from "#packages/db/schema";
import type { StructuredResume } from "#packages/structured-resume";

import type { CandidateMetadata, Resume, ResumeSummary, ResumeVariant } from "../schema";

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

/** A new resume and its original variant, before the variant is processed. */
interface ProcessingResume {
  resumeId: string;
  variantId: string;
  title: string;
  metadata: CandidateMetadata;
}

/**
 * Inserts a resume (title and metadata) with a processing original variant into the profile.
 * Returns false when either ID is taken, except by this profile's same resume whose original
 * variant is still processing: a retried insert succeeds.
 */
export async function insertProcessingResume(
  profileId: string,
  { resumeId, variantId, title, metadata }: ProcessingResume,
): Promise<boolean> {
  const { country, employmentTypes = [], locationTypes = [], languages = {} } = metadata;
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        resumeId: resumeVariants.resumeId,
        parentId: resumeVariants.parentId,
        status: resumeVariants.status,
        profileId: resumes.profileId,
      })
      .from(resumeVariants)
      .innerJoin(resumes, eq(resumes.id, resumeVariants.resumeId))
      .where(eq(resumeVariants.id, variantId));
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
      .values({
        id: resumeId,
        profileId,
        title,
        country,
        employmentTypes,
        locationTypes,
        languages,
      })
      .onConflictDoNothing({ target: resumes.id })
      .returning({ id: resumes.id });
    if (!inserted.length) return false;
    await tx
      .insert(resumeVariants)
      .values({ id: variantId, resumeId, parentId: null, status: "processing" });
    return true;
  });
}

/** Stores a processing variant's Markdown and structured resume; marks it ready. */
export async function completeVariant(
  variantId: string,
  markdown: string,
  structured: StructuredResume,
): Promise<void> {
  await db
    .update(resumeVariants)
    .set({
      status: "ready",
      markdown,
      structured: { lines: structured.lines, roles: structured.roles },
    })
    .where(and(eq(resumeVariants.id, variantId), eq(resumeVariants.status, "processing")));
}

/** IDs of the user's profile; a subquery, so absent users match nothing. */
function profileIdsOf(userId: string) {
  return db.select({ id: profiles.id }).from(profiles).where(eq(profiles.userId, userId));
}

type ResumeRow = typeof resumes.$inferSelect;
type VariantRow = typeof resumeVariants.$inferSelect;

function metadataOf(resume: ResumeRow): CandidateMetadata {
  return {
    country: resume.country ?? undefined,
    employmentTypes: resume.employmentTypes,
    locationTypes: resume.locationTypes,
    languages: resume.languages,
  };
}

function variantOf(variant: VariantRow): ResumeVariant {
  const { id, parentId } = variant;
  if (variant.status === "processing") return { id, parentId, status: "processing" };
  const { markdown, structured } = variant;
  if (markdown === null || structured === null) {
    throw new Error(`Ready resume variant ${id} has no Markdown or structured resume`);
  }
  return {
    id,
    parentId,
    status: "ready",
    markdown,
    structured: { lines: structured.lines, roles: structured.roles },
  };
}

/** Joins each resume to its original variant. */
const originalVariant = and(
  eq(resumeVariants.resumeId, resumes.id),
  isNull(resumeVariants.parentId),
);

/** A resume with its original variant; undefined unless it belongs to the user and is not deleted. */
export async function findResume(userId: string, resumeId: string): Promise<Resume | undefined> {
  const [row] = await db
    .select()
    .from(resumes)
    .innerJoin(resumeVariants, originalVariant)
    .where(
      and(
        eq(resumes.id, resumeId),
        inArray(resumes.profileId, profileIdsOf(userId)),
        isNull(resumes.deletedAt),
      ),
    );
  if (!row) return undefined;
  const { resumes: resume } = row;
  return {
    id: resume.id,
    title: resume.title,
    metadata: metadataOf(resume),
    original: variantOf(row.resume_variants),
  };
}

/** The user's resumes that are not deleted, oldest first; empty for an unknown user. */
export async function listResumes(userId: string): Promise<ResumeSummary[]> {
  const rows = await db
    .select({
      resume: resumes,
      original: {
        id: resumeVariants.id,
        parentId: resumeVariants.parentId,
        status: resumeVariants.status,
      },
    })
    .from(resumes)
    .innerJoin(resumeVariants, originalVariant)
    .where(and(inArray(resumes.profileId, profileIdsOf(userId)), isNull(resumes.deletedAt)))
    .orderBy(asc(resumes.createdAt), asc(resumes.id));
  return rows.map(({ resume, original }) => ({
    id: resume.id,
    title: resume.title,
    metadata: metadataOf(resume),
    original,
    createdAt: resume.createdAt.toISOString(),
  }));
}

/**
 * Soft-deletes the user's resume, keeping the first deletion time. Returns false unless the
 * resume belongs to the user; deleting a deleted resume returns true.
 */
export async function softDeleteResume(userId: string, resumeId: string): Promise<boolean> {
  const deleted = await db
    .update(resumes)
    .set({ deletedAt: sql`coalesce(${resumes.deletedAt}, now())` })
    .where(and(eq(resumes.id, resumeId), inArray(resumes.profileId, profileIdsOf(userId))))
    .returning({ id: resumes.id });
  return deleted.length > 0;
}
