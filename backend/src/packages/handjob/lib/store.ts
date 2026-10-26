import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { InvalidInputError, NotFoundError } from "#lib/errors";
import { db } from "#packages/db";
import {
  jobs,
  labels,
  profileJobLabels,
  profileJobs,
  profiles,
  resumeVersionJobs,
  resumeVersions,
  resumes,
} from "#packages/db/schema";
import { criterionAssessmentSchema } from "#packages/matching-core/schema";
import { structuredJobSchema } from "#packages/structured-job/schema";

import {
  createLabelInputSchema,
  labelSchema,
  listLabelsInputSchema,
  listLabelsOutputSchema,
  type CreateLabelInput,
  type ListLabelsInput,
  setJobSeenOutputSchema,
  setJobLabelOutputSchema,
  type SetJobLabelInput,
  type SetJobLabelOutput,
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
  getJobOutputSchema,
  type GetJobOutput,
  type JobListEntry,
  type JobListMatch,
  type Match,
} from "../schema";

/** Label storage failed; the HTTP boundary returns no database or user details. */
export class LabelStoreFailed extends Schema.TaggedError<LabelStoreFailed>()("LabelStoreFailed", {
  operation: Schema.Literals(["listLabels", "createLabel", "setJobLabel"]),
  cause: Schema.Unknown,
}) {
  override get message() {
    return `Label storage failed during ${this.operation}`;
  }
}

const labelColumns = { id: labels.id, name: labels.name, color: labels.color };

/** Lists only this user's labels, oldest first; legacy colorless labels display as zinc. */
export const listLabels = Effect.fn("Handjob.listLabels")(function* (input: ListLabelsInput) {
  const parsed = listLabelsInputSchema.safeParse(input);
  if (!parsed.success) return yield* Effect.fail(new InvalidInputError({ cause: parsed.error }));
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
        .select(labelColumns)
        .from(labels)
        .innerJoin(profiles, eq(profiles.id, labels.profileId))
        .where(eq(profiles.userId, parsed.data.userId))
        .orderBy(asc(labels.createdAt), asc(labels.id)),
    catch: (cause) => new LabelStoreFailed({ operation: "listLabels", cause }),
  });
  return listLabelsOutputSchema.parse(rows.map((row) => ({ ...row, color: row.color ?? "zinc" })));
});

/** Creates a label under the caller's profile, creating that profile on first use atomically. */
export const createLabel = Effect.fn("Handjob.createLabel")(function* (input: CreateLabelInput) {
  const parsed = createLabelInputSchema.safeParse(input);
  if (!parsed.success) return yield* Effect.fail(new InvalidInputError({ cause: parsed.error }));
  const { userId, name, color } = parsed.data;
  const row = yield* Effect.tryPromise({
    try: () =>
      db.transaction(async (tx) => {
        const [profile] = await tx
          .insert(profiles)
          .values({ userId })
          .onConflictDoUpdate({ target: profiles.userId, set: { userId } })
          .returning({ id: profiles.id });
        if (!profile) throw new Error("Label profile insert returned no row");
        const [label] = await tx
          .insert(labels)
          .values({ profileId: profile.id, name, color })
          .returning(labelColumns);
        return label;
      }),
    catch: (cause) => new LabelStoreFailed({ operation: "createLabel", cause }),
  });
  return labelSchema.parse(row);
});

/** Joins a resume version to its resume when it is the resume's original, its only version. */
const originalVersionOfResume = and(
  eq(resumes.id, resumeVersions.resumeId),
  isNull(resumeVersions.parentId),
);

/** Full job and the user's note; jobs outside the user's job list are indistinguishable from missing ones. */
export async function findJob(userId: string, jobId: string): Promise<GetJobOutput | undefined> {
  const [row] = await db
    .select({ job: jobs, note: profileJobs.note })
    .from(profileJobs)
    .innerJoin(profiles, eq(profiles.id, profileJobs.profileId))
    .innerJoin(jobs, eq(jobs.id, profileJobs.jobId))
    .where(and(eq(profileJobs.jobId, jobId), eq(profiles.userId, userId)));
  if (!row) return undefined;
  // Stored JSON is a boundary: corrupt jobs/classifiers are defects, not partial responses.
  return getJobOutputSchema.parse({
    ...row.job,
    datePosted: row.job.datePosted.toISOString(),
    lastFetchedAt: row.job.lastFetchedAt.toISOString(),
    note: row.note,
    jobClassifiers: row.job.classifierResults ?? {},
  });
}

/**
 * The user's job list, newest posting first, then by job ID; empty for unknown users. Each entry
 * holds the matches of the user's resumes that are not deleted, oldest resume first. Labels are
 * limited to the profile's labels, oldest added first.
 */
export async function findJobEntries(userId: string): Promise<JobListEntry[]> {
  // Repeatable read: entries, matches and labels come from one snapshot.
  const snapshot = await db.transaction(
    async (tx) => {
      const [profile] = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.userId, userId));
      if (!profile) return undefined;

      const rows = await tx
        .select({
          job: {
            id: jobs.id,
            title: jobs.title,
            company: jobs.company,
            url: jobs.url,
            datePosted: jobs.datePosted,
            lastFetchedAt: jobs.lastFetchedAt,
            offline: jobs.offline,
            salary: jobs.salary,
            employmentType: jobs.employmentType,
            locationTypes: jobs.locationTypes,
            candidateCountries: jobs.candidateCountries,
            classifierResults: jobs.classifierResults,
          },
          triage: {
            seenAt: profileJobs.seenAt,
            stage: profileJobs.stage,
            stageChangedAt: profileJobs.stageChangedAt,
            hiddenAt: profileJobs.hiddenAt,
            starredAt: profileJobs.starredAt,
            appliedAt: profileJobs.appliedAt,
            note: profileJobs.note,
          },
        })
        .from(profileJobs)
        .innerJoin(jobs, eq(jobs.id, profileJobs.jobId))
        .where(eq(profileJobs.profileId, profile.id))
        .orderBy(desc(jobs.datePosted), asc(jobs.id));

      const matchRows = await tx
        .select({
          jobId: resumeVersionJobs.jobId,
          resumeId: resumes.id,
          status: resumeVersionJobs.matchStatus,
          asOf: resumeVersionJobs.matchedAsOf,
          criterionAssessments: resumeVersionJobs.criterionAssessments,
          classifiers: resumeVersionJobs.classifierResults,
          structuredJob: jobs.structured,
        })
        .from(resumeVersionJobs)
        .innerJoin(resumeVersions, eq(resumeVersions.id, resumeVersionJobs.resumeVersionId))
        .innerJoin(resumes, originalVersionOfResume)
        .innerJoin(jobs, eq(jobs.id, resumeVersionJobs.jobId))
        .where(and(eq(resumes.profileId, profile.id), isNull(resumes.deletedAt)))
        .orderBy(asc(resumes.createdAt), asc(resumes.id));

      const labelRows = await tx
        .select({ jobId: profileJobLabels.jobId, labelId: profileJobLabels.labelId })
        .from(profileJobLabels)
        .innerJoin(labels, eq(labels.id, profileJobLabels.labelId))
        .where(and(eq(profileJobLabels.profileId, profile.id), eq(labels.profileId, profile.id)))
        .orderBy(asc(profileJobLabels.addedAt), asc(profileJobLabels.labelId));
      return { rows, matchRows, labelRows };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  if (!snapshot) return [];
  const { rows, matchRows, labelRows } = snapshot;
  const labelIdsByJob = Map.groupBy(labelRows, (row) => row.jobId);
  const matchesByJob = Map.groupBy(matchRows, (row) => row.jobId);

  return rows.map(({ job, triage }): JobListEntry => {
    const { classifierResults, ...jobFacts } = job;
    return {
      job: {
        ...jobFacts,
        datePosted: jobFacts.datePosted.toISOString(),
        lastFetchedAt: jobFacts.lastFetchedAt.toISOString(),
      },
      jobClassifiers: classifierResults ?? {},
      seenAt: triage.seenAt?.toISOString() ?? null,
      stage: triage.stage,
      stageChangedAt: triage.stageChangedAt?.toISOString() ?? null,
      hiddenAt: triage.hiddenAt?.toISOString() ?? null,
      starredAt: triage.starredAt?.toISOString() ?? null,
      appliedAt: triage.appliedAt?.toISOString() ?? null,
      note: triage.note,
      labelIds: labelIdsByJob.get(job.id)?.map(({ labelId }) => labelId) ?? [],
      matches: (matchesByJob.get(job.id) ?? []).map((match): JobListMatch => ({
        resumeId: match.resumeId,
        status: match.status,
        asOf: match.asOf,
        summary: summarizeJobMatch(match.criterionAssessments, match.structuredJob),
        classifiers: match.classifiers ?? {},
      })),
    };
  });
}

/** Corrupt stored matches are defects: never present partial or ambiguously attributed counts. */
function summarizeJobMatch(
  storedAssessments: unknown,
  storedStructuredJob: unknown,
): JobListMatch["summary"] {
  if (storedAssessments === null) return null;
  const assessments = criterionAssessmentSchema.array().safeParse(storedAssessments);
  const structuredJob = structuredJobSchema.safeParse(storedStructuredJob);
  if (!assessments.success || !structuredJob.success) {
    throw new Error("Job match summary has invalid stored assessments or structured job");
  }
  const criterions = new Map(
    structuredJob.data.criterions.map((criterion) => [criterion.id, criterion]),
  );
  if (criterions.size !== structuredJob.data.criterions.length) {
    throw new Error("Job match summary has duplicate structured job criterion IDs");
  }
  const summary = {
    required: { met: 0, not_met: 0, unknown: 0 },
    preferred: { met: 0, not_met: 0, unknown: 0 },
  };
  const assessedIds = new Set<string>();
  for (const { criterionId, assessment } of assessments.data) {
    const criterion = criterions.get(criterionId);
    if (!criterion) {
      throw new Error("Job match summary references an unknown criterion ID");
    }
    if (assessedIds.has(criterionId)) {
      throw new Error("Job match summary has duplicate criterion assessments");
    }
    assessedIds.add(criterionId);
    summary[criterion.importance][assessment]++;
  }
  if (assessedIds.size !== criterions.size) {
    throw new Error("Job match summary is missing criterion assessments");
  }
  return summary;
}

/** A match of the user's resume; undefined unless the resume is not deleted. */
export async function findMatch(
  userId: string,
  resumeId: string,
  jobId: string,
): Promise<Match | undefined> {
  const [row] = await db
    .select({
      status: resumeVersionJobs.matchStatus,
      asOf: resumeVersionJobs.matchedAsOf,
      criterionAssessments: resumeVersionJobs.criterionAssessments,
      structuredJob: jobs.structured,
      structuredResume: resumeVersions.structured,
    })
    .from(resumeVersionJobs)
    .innerJoin(resumeVersions, eq(resumeVersions.id, resumeVersionJobs.resumeVersionId))
    .innerJoin(resumes, originalVersionOfResume)
    .innerJoin(profiles, eq(profiles.id, resumes.profileId))
    .innerJoin(jobs, eq(jobs.id, resumeVersionJobs.jobId))
    .where(
      and(
        eq(resumes.id, resumeId),
        eq(resumeVersionJobs.jobId, jobId),
        eq(profiles.userId, userId),
        isNull(resumes.deletedAt),
      ),
    );
  if (!row) return undefined;
  const citedResumeLines = new Set(
    row.criterionAssessments?.flatMap((assessment) => assessment.resumeEvidenceIds),
  );
  return {
    status: row.status,
    asOf: row.asOf,
    criterionAssessments: row.criterionAssessments,
    criterions: row.structuredJob
      ? Object.fromEntries(
          row.structuredJob.criterions.map(({ id, ...criterion }) => [id, criterion]),
        )
      : null,
    jobEvidence: row.structuredJob?.evidence ?? {},
    resumeEvidence: Object.fromEntries(
      (row.structuredResume?.lines ?? [])
        .filter((line) => citedResumeLines.has(line.id))
        .map(({ id, text }) => [id, { text }]),
    ),
  };
}

type JobActionTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Lock the user's job list entries before writing. Stable lock order prevents overlapping bulk
 * requests from deadlocking.
 */
async function withJobEntries<T>(
  input: Pick<SetJobSeenInput, "userId" | "jobIds">,
  save: (
    tx: JobActionTransaction,
    entries: ReturnType<typeof entriesOf>,
    profileId: string,
  ) => Promise<T>,
): Promise<T> {
  const jobIds = [...new Set(input.jobIds)];
  return db.transaction(async (tx) => {
    const [profile] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.userId, input.userId));
    if (!profile) throw new NotFoundError("Job action entries not found");
    const entries = entriesOf(profile.id, jobIds);
    const locked = await tx
      .select({ jobId: profileJobs.jobId })
      .from(profileJobs)
      .where(entries)
      .orderBy(asc(profileJobs.jobId))
      .for("update");
    if (locked.length !== jobIds.length) throw new NotFoundError("Job action entries not found");
    return save(tx, entries, profile.id);
  });
}

/** The profile's job list entries for these jobs. */
function entriesOf(profileId: string, jobIds: string[]) {
  return and(eq(profileJobs.profileId, profileId), inArray(profileJobs.jobId, jobIds));
}

/** Atomically edits one owned label on locked profile jobs; repeats retain membership timestamps. */
export async function saveJobLabel(input: SetJobLabelInput): Promise<SetJobLabelOutput> {
  return withJobEntries(input, async (tx, _entries, profileId) => {
    const [label] = await tx
      .select({ id: labels.id })
      .from(labels)
      .where(and(eq(labels.id, input.labelId), eq(labels.profileId, profileId)))
      .for("share");
    if (!label) throw new NotFoundError("Job label not found");
    const jobIds = [...new Set(input.jobIds)];
    const memberships = and(
      eq(profileJobLabels.profileId, profileId),
      inArray(profileJobLabels.jobId, jobIds),
    );
    if (input.present) {
      await tx
        .insert(profileJobLabels)
        .values(jobIds.map((jobId) => ({ profileId, jobId, labelId: label.id })))
        .onConflictDoNothing();
    } else {
      await tx
        .delete(profileJobLabels)
        .where(and(memberships, eq(profileJobLabels.labelId, label.id)));
    }
    const rows = await tx
      .select({ jobId: profileJobLabels.jobId, labelId: profileJobLabels.labelId })
      .from(profileJobLabels)
      .innerJoin(labels, eq(labels.id, profileJobLabels.labelId))
      .where(and(memberships, eq(labels.profileId, profileId)))
      .orderBy(asc(profileJobLabels.addedAt), asc(profileJobLabels.labelId));
    const byJob = Map.groupBy(rows, (row) => row.jobId);
    return setJobLabelOutputSchema.parse(
      jobIds.map((jobId) => ({
        jobId,
        labelIds: byJob.get(jobId)?.map((row) => row.labelId) ?? [],
      })),
    );
  });
}

/** Sets only seen state on locked entries, preserving an existing seen time. */
export async function saveJobSeen(input: SetJobSeenInput): Promise<SetJobSeenOutput> {
  return withJobEntries(input, async (tx, entries) => {
    const rows = await tx
      .update(profileJobs)
      .set({ seenAt: input.seen ? sql`coalesce(${profileJobs.seenAt}, now())` : null })
      .where(entries)
      .returning({ jobId: profileJobs.jobId, seenAt: profileJobs.seenAt });
    return setJobSeenOutputSchema.parse(
      rows.map((row) => ({ jobId: row.jobId, seenAt: row.seenAt?.toISOString() ?? null })),
    );
  });
}

/** A stage transition changes its time and seen state; setting the current stage changes nothing. */
export async function saveJobStage(input: SetJobStageInput): Promise<SetJobStageOutput> {
  return withJobEntries(input, async (tx, entries) => {
    const changed = sql`${profileJobs.stage} is distinct from ${input.stage}`;
    const rows = await tx
      .update(profileJobs)
      .set({
        stage: input.stage,
        stageChangedAt: sql`case when ${changed} then now() else ${profileJobs.stageChangedAt} end`,
        appliedAt:
          input.stage === "applied"
            ? sql`case when ${changed} then now() else ${profileJobs.appliedAt} end`
            : profileJobs.appliedAt,
        seenAt: sql`case when ${changed} then coalesce(${profileJobs.seenAt}, now()) else ${profileJobs.seenAt} end`,
      })
      .where(entries)
      .returning({
        jobId: profileJobs.jobId,
        stage: profileJobs.stage,
        stageChangedAt: profileJobs.stageChangedAt,
        appliedAt: profileJobs.appliedAt,
        seenAt: profileJobs.seenAt,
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
  return withJobEntries(input, async (tx, entries) => {
    const rows = await tx
      .update(profileJobs)
      .set({ starredAt: input.starred ? sql`coalesce(${profileJobs.starredAt}, now())` : null })
      .where(entries)
      .returning({ jobId: profileJobs.jobId, starredAt: profileJobs.starredAt });
    return setJobStarredOutputSchema.parse(
      rows.map((row) => ({ jobId: row.jobId, starredAt: row.starredAt?.toISOString() ?? null })),
    );
  });
}

/** Hiding and restoring also mark seen, without replacing timestamps already present. */
export async function saveJobHidden(input: SetJobHiddenInput): Promise<SetJobHiddenOutput> {
  return withJobEntries(input, async (tx, entries) => {
    const rows = await tx
      .update(profileJobs)
      .set({
        hiddenAt: input.hidden ? sql`coalesce(${profileJobs.hiddenAt}, now())` : null,
        seenAt: sql`coalesce(${profileJobs.seenAt}, now())`,
      })
      .where(entries)
      .returning({
        jobId: profileJobs.jobId,
        hiddenAt: profileJobs.hiddenAt,
        seenAt: profileJobs.seenAt,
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
  return withJobEntries({ ...input, jobIds: [input.jobId] }, async (tx, entries) => {
    const [row] = await tx
      .update(profileJobs)
      .set({ note: input.note.trim() ? input.note : null })
      .where(entries)
      .returning({ jobId: profileJobs.jobId, note: profileJobs.note });
    return setJobNoteOutputSchema.parse(row);
  });
}
