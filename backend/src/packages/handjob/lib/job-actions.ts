import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { NotFoundError } from "#lib/errors";
import { db } from "#packages/db";
import { profiles, resumeBuckets, resumeJobs, resumes } from "#packages/db/schema";

import {
  setJobSeenOutputSchema,
  setJobStageOutputSchema,
  setJobStarredOutputSchema,
  setJobHiddenOutputSchema,
  setJobNoteOutputSchema,
  type SetJobSeenInput,
  type SetJobSeenOutput,
  type SetJobStageInput,
  type SetJobStageOutput,
  type SetJobStarredInput,
  type SetJobStarredOutput,
  type SetJobHiddenInput,
  type SetJobHiddenOutput,
  type SetJobNoteInput,
  type SetJobNoteOutput,
} from "../schema";

type JobActionTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Lock ownership and entries before writing. Stable lock order prevents overlapping bulk requests
 * from deadlocking; parent share locks keep deletion/ownership changes outside this transaction.
 */
async function withJobEntries<T>(
  input: Pick<SetJobSeenInput, "userId" | "resumeId" | "jobIds">,
  save: (tx: JobActionTransaction, jobIds: string[]) => Promise<T>,
): Promise<T> {
  const jobIds = [...new Set(input.jobIds)];
  return db.transaction(async (tx) => {
    const [owned] = await tx
      .select({ id: resumes.id })
      .from(resumes)
      .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
      .innerJoin(profiles, eq(profiles.id, resumeBuckets.profileId))
      .where(
        and(
          eq(resumes.id, input.resumeId),
          eq(profiles.userId, input.userId),
          isNull(resumes.deletedAt),
          isNull(resumeBuckets.deletedAt),
        ),
      )
      .for("share");
    if (!owned) throw new NotFoundError("Job action resume not found");

    const entries = await tx
      .select({ jobId: resumeJobs.jobId })
      .from(resumeJobs)
      .where(and(eq(resumeJobs.resumeId, input.resumeId), inArray(resumeJobs.jobId, jobIds)))
      .orderBy(asc(resumeJobs.jobId))
      .for("update");
    if (entries.length !== jobIds.length) throw new NotFoundError("Job action entries not found");
    return save(tx, jobIds);
  });
}

/** Sets only seen state on locked, owned entries, preserving an existing seen time. */
export async function saveJobSeen(input: SetJobSeenInput): Promise<SetJobSeenOutput> {
  return withJobEntries(input, async (tx, jobIds) => {
    const rows = await tx
      .update(resumeJobs)
      .set({ seenAt: input.seen ? sql`coalesce(${resumeJobs.seenAt}, now())` : null })
      .where(and(eq(resumeJobs.resumeId, input.resumeId), inArray(resumeJobs.jobId, jobIds)))
      .returning({ jobId: resumeJobs.jobId, seenAt: resumeJobs.seenAt });
    return setJobSeenOutputSchema.parse(
      rows.map((row) => ({ jobId: row.jobId, seenAt: row.seenAt?.toISOString() ?? null })),
    );
  });
}

/** A stage transition changes its time and seen state; setting the current stage changes nothing. */
export async function saveJobStage(input: SetJobStageInput): Promise<SetJobStageOutput> {
  return withJobEntries(input, async (tx, jobIds) => {
    const changed = sql`${resumeJobs.stage} is distinct from ${input.stage}`;
    const rows = await tx
      .update(resumeJobs)
      .set({
        stage: input.stage,
        stageChangedAt: sql`case when ${changed} then now() else ${resumeJobs.stageChangedAt} end`,
        appliedAt:
          input.stage === "applied"
            ? sql`case when ${changed} then now() else ${resumeJobs.appliedAt} end`
            : resumeJobs.appliedAt,
        seenAt: sql`case when ${changed} then coalesce(${resumeJobs.seenAt}, now()) else ${resumeJobs.seenAt} end`,
      })
      .where(and(eq(resumeJobs.resumeId, input.resumeId), inArray(resumeJobs.jobId, jobIds)))
      .returning({
        jobId: resumeJobs.jobId,
        stage: resumeJobs.stage,
        stageChangedAt: resumeJobs.stageChangedAt,
        appliedAt: resumeJobs.appliedAt,
        seenAt: resumeJobs.seenAt,
      });
    return setJobStageOutputSchema.parse(
      rows.map((row) => ({
        ...row,
        stageChangedAt: row.stageChangedAt?.toISOString() ?? null,
        appliedAt: row.appliedAt?.toISOString() ?? null,
        seenAt: row.seenAt?.toISOString() ?? null,
      })),
    );
  });
}

/** Sets only star state, retaining the first time while the star remains set. */
export async function saveJobStarred(input: SetJobStarredInput): Promise<SetJobStarredOutput> {
  return withJobEntries(input, async (tx, jobIds) => {
    const rows = await tx
      .update(resumeJobs)
      .set({ starredAt: input.starred ? sql`coalesce(${resumeJobs.starredAt}, now())` : null })
      .where(and(eq(resumeJobs.resumeId, input.resumeId), inArray(resumeJobs.jobId, jobIds)))
      .returning({ jobId: resumeJobs.jobId, starredAt: resumeJobs.starredAt });
    return setJobStarredOutputSchema.parse(
      rows.map((row) => ({ jobId: row.jobId, starredAt: row.starredAt?.toISOString() ?? null })),
    );
  });
}

/** Hiding and restoring also mark seen, without replacing timestamps already present. */
export async function saveJobHidden(input: SetJobHiddenInput): Promise<SetJobHiddenOutput> {
  return withJobEntries(input, async (tx, jobIds) => {
    const rows = await tx
      .update(resumeJobs)
      .set({
        hiddenAt: input.hidden ? sql`coalesce(${resumeJobs.hiddenAt}, now())` : null,
        seenAt: sql`coalesce(${resumeJobs.seenAt}, now())`,
      })
      .where(and(eq(resumeJobs.resumeId, input.resumeId), inArray(resumeJobs.jobId, jobIds)))
      .returning({
        jobId: resumeJobs.jobId,
        hiddenAt: resumeJobs.hiddenAt,
        seenAt: resumeJobs.seenAt,
      });
    return setJobHiddenOutputSchema.parse(
      rows.map((row) => ({
        jobId: row.jobId,
        hiddenAt: row.hiddenAt?.toISOString() ?? null,
        seenAt: row.seenAt?.toISOString() ?? null,
      })),
    );
  });
}

/** Stores one private note without modifying any timestamps or other fields. */
export async function saveJobNote(input: SetJobNoteInput): Promise<SetJobNoteOutput> {
  return withJobEntries({ ...input, jobIds: [input.jobId] }, async (tx) => {
    const [row] = await tx
      .update(resumeJobs)
      .set({ note: input.note.trim() ? input.note : null })
      .where(and(eq(resumeJobs.resumeId, input.resumeId), eq(resumeJobs.jobId, input.jobId)))
      .returning({ jobId: resumeJobs.jobId, note: resumeJobs.note });
    return setJobNoteOutputSchema.parse(row);
  });
}
