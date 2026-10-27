import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  type EffectDrizzleQueryError,
  EffectTransactionRollbackError,
} from "drizzle-orm/effect-core";
import { Context, Effect, Layer, Schema } from "effect";

import { type DatabaseError, EffectDatabase } from "#packages/db/effect-database";
import { profiles, resumeVersions, resumes } from "#packages/db/schema";
import type { StructuredResume } from "#packages/structured-resume";

import {
  type createResumeInputSchema,
  type Profile,
  profileSchema,
  type Resume,
  type ResumeSummary,
} from "../schema";

/** A new resume and its original version, before the version is processed. */
type ProcessingResume = Omit<typeof createResumeInputSchema.Type, "userId" | "source">;

type ResumeCreationResult =
  | { kind: "processing-required" }
  | { kind: "already-ready" }
  | { kind: "conflict" };

/** Profile and resume persistence; creation identity and original versions stay atomic. */
export class ProfileStore extends Context.Service<
  ProfileStore,
  {
    readonly findProfile: (
      userId: string,
    ) => Effect.Effect<Profile | undefined, EffectDrizzleQueryError>;
    readonly saveProfile: (
      userId: string,
      profile: Profile,
    ) => Effect.Effect<Profile, EffectDrizzleQueryError>;
    readonly ensureProfile: (userId: string) => Effect.Effect<string, EffectDrizzleQueryError>;
    readonly beginResumeCreation: (
      profileId: string,
      resume: ProcessingResume,
      creationInvocationId: string,
    ) => Effect.Effect<ResumeCreationResult, DatabaseError>;
    readonly completeResumeVersion: (
      resumeVersionId: string,
      markdown: string,
      structured: StructuredResume,
    ) => Effect.Effect<void, EffectDrizzleQueryError>;
    readonly findResume: (
      userId: string,
      resumeId: string,
    ) => Effect.Effect<Resume | undefined, EffectDrizzleQueryError>;
    readonly listResumes: (
      userId: string,
    ) => Effect.Effect<ResumeSummary[], EffectDrizzleQueryError>;
    readonly softDeleteResume: (
      userId: string,
      resumeId: string,
    ) => Effect.Effect<boolean, EffectDrizzleQueryError>;
  }
>()("resume-match/ProfileStore") {}

/** Construct profile persistence from the process-owned native database. */
export const profileStoreLayer = Layer.effect(
  ProfileStore,
  Effect.gen(function* () {
    const db = yield* EffectDatabase;
    /** Stored profile columns returned by profile reads and writes. */
    const profileColumns = {
      country: profiles.country,
      employmentTypes: profiles.employmentTypes,
      locationTypes: profiles.locationTypes,
      languages: profiles.languages,
    };

    /** The user's stored profile; undefined before the user's first profile write or resume. */
    const findProfile = Effect.fn("ProfileStore.findProfile")(function* (userId: string) {
      const [row] = yield* db
        .select(profileColumns)
        .from(profiles)
        .where(eq(profiles.userId, userId));
      return row && Schema.decodeUnknownSync(profileSchema)(row);
    });

    /** Replaces the user's profile, inserting it on first use. */
    const saveProfile = Effect.fn("ProfileStore.saveProfile")(function* (
      userId: string,
      profile: Profile,
    ) {
      const columns = {
        ...profile,
        employmentTypes: [...profile.employmentTypes],
        locationTypes: [...profile.locationTypes],
      };
      const [row] = yield* db
        .insert(profiles)
        .values({ userId, ...columns })
        .onConflictDoUpdate({ target: profiles.userId, set: columns })
        .returning(profileColumns);
      if (!row) throw new Error(`Profile for user ${userId} was not returned`);
      return Schema.decodeUnknownSync(profileSchema)(row);
    });

    /** The user's profile ID, inserting the profile on first use. */
    const ensureProfile = Effect.fn("ProfileStore.ensureProfile")(function* (userId: string) {
      // A no-op update makes RETURNING yield the existing row on conflict.
      const [row] = yield* db
        .insert(profiles)
        .values({ userId })
        .onConflictDoUpdate({ target: profiles.userId, set: { userId } })
        .returning({ id: profiles.id });
      if (!row) throw new Error(`Profile for user ${userId} was not returned`);
      return row.id;
    });

    /**
     * Creates a resume and its original version, or recovers the same creation invocation.
     * Distinguishes unfinished processing from an already-ready receipt; other creations conflict.
     */
    const beginResumeCreation = Effect.fn("ProfileStore.beginResumeCreation")(function* (
      profileId: string,
      { resumeId, title }: ProcessingResume,
      creationInvocationId: string,
    ) {
      return yield* db
        .transaction((tx) =>
          Effect.gen(function* (): Effect.fn.Return<
            ResumeCreationResult,
            EffectDrizzleQueryError | EffectTransactionRollbackError
          > {
            const inserted = yield* tx
              .insert(resumes)
              .values({ id: resumeId, profileId, title, creationInvocationId })
              .onConflictDoNothing({ target: resumes.id })
              .returning({ id: resumes.id });
            if (!inserted.length) {
              // Read after any concurrent insert commits, so its owner is visible.
              const [existing] = yield* tx
                .select({ status: resumeVersions.status })
                .from(resumes)
                .innerJoin(resumeVersions, eq(resumes.id, resumeVersions.resumeId))
                .where(
                  and(
                    eq(resumes.id, resumeId),
                    eq(resumes.profileId, profileId),
                    eq(resumes.creationInvocationId, creationInvocationId),
                    eq(resumeVersions.id, resumeId),
                    isNull(resumeVersions.parentId),
                  ),
                );
              if (!existing) return { kind: "conflict" };
              return {
                kind: existing.status === "ready" ? "already-ready" : "processing-required",
              };
            }
            const versions = yield* tx
              .insert(resumeVersions)
              .values({ id: resumeId, resumeId, parentId: null, status: "processing" })
              .onConflictDoNothing()
              .returning({ id: resumeVersions.id });
            if (!versions.length) return yield* tx.rollback();
            return { kind: "processing-required" };
          }),
        )
        .pipe(
          Effect.catchTag("EffectTransactionRollbackError", () =>
            Effect.succeed({ kind: "conflict" } as const),
          ),
        );
    });

    /** Stores a processing resume version's Markdown and structured resume; marks it ready. */
    const completeResumeVersion = Effect.fn("ProfileStore.completeResumeVersion")(function* (
      resumeVersionId: string,
      markdown: string,
      structured: StructuredResume,
    ) {
      yield* db
        .update(resumeVersions)
        .set({ status: "ready" as const, markdown, structured })
        .where(
          and(eq(resumeVersions.id, resumeVersionId), eq(resumeVersions.status, "processing")),
        );
    });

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
    const findResume = Effect.fn("ProfileStore.findResume")(function* (
      userId: string,
      resumeId: string,
    ) {
      const [row] = yield* db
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
      if (summary.status === "processing") return { ...summary, status: "processing" as const };
      if (markdown === null || structured === null) {
        throw new Error(`Ready resume ${summary.id} has no Markdown or structured resume`);
      }
      return { ...summary, status: "ready" as const, markdown, structured };
    });

    /** Visible resumes owned by the user, oldest first, without content. */
    const listResumes = Effect.fn("ProfileStore.listResumes")(function* (userId: string) {
      const rows = yield* db
        .select(resumeSummaryColumns)
        .from(resumes)
        .innerJoin(resumeVersions, originalVersion)
        .where(ownedBy(userId))
        .orderBy(asc(resumes.createdAt), asc(resumes.id));
      return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
    });

    /**
     * Soft-deletes one owned resume; repeated deletion succeeds without changing its timestamp. Its
     * matches stop being read; the user's job list and triage are kept.
     */
    const softDeleteResume = Effect.fn("ProfileStore.softDeleteResume")(function* (
      userId: string,
      resumeId: string,
    ) {
      const deleted = yield* db
        .update(resumes)
        .set({ deletedAt: sql`coalesce(${resumes.deletedAt}, now())` })
        .where(and(eq(resumes.id, resumeId), inArray(resumes.profileId, profileIdsOf(userId))))
        .returning({ id: resumes.id });
      return deleted.length > 0;
    });

    return ProfileStore.of({
      findProfile,
      saveProfile,
      ensureProfile,
      beginResumeCreation,
      completeResumeVersion,
      findResume,
      listResumes,
      softDeleteResume,
    });
  }),
);
