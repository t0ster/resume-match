export * as ProfileStore from "./store";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  type EffectDrizzleQueryError,
  EffectTransactionRollbackError,
} from "drizzle-orm/effect-core";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import type { UserId } from "#lib/auth";
import { Database } from "#packages/db/service";

import {
  type CreateResumeInput,
  originalVersionId,
  type Profile,
  type ProfilePatch,
  type ProfileId,
  profileIdSchema,
  type RenameResumeInput,
  ResumeAlreadyExists,
  type ResumeId,
  resumeIdSchema,
  ResumeNotFound,
  type ResumeVersionId,
  resumeVersionIdSchema,
  type TextStatus,
} from "../schema";
import { profiles, resumeVersions, resumes } from "./tables";

/** A stored resume without its text; its text status is its original version's. */
export interface StoredResume {
  readonly id: ResumeId;
  readonly title: string;
  readonly createdAt: DateTime.Utc;
  readonly textStatus: TextStatus;
}

/** A resume version of a non-deleted resume, without its text. */
export interface StoredResumeVersion {
  readonly resumeVersionId: ResumeVersionId;
  readonly resumeId: ResumeId;
  readonly profileId: ProfileId;
  readonly textStatus: TextStatus;
}

/**
 * Profile and resume persistence. Database failures are defects; methods fail only with the
 * domain errors in `../schema`.
 */
export interface Interface {
  /** The user's stored profile; null before the user's first profile write or resume. */
  readonly getProfile: (userId: UserId) => Effect.Effect<Profile | null>;
  /** The user's profile ID; undefined before the user's first profile write or resume. */
  readonly getProfileId: (userId: UserId) => Effect.Effect<ProfileId | undefined>;
  /** The user's profile ID, inserting an empty profile on first use. */
  readonly ensureProfileId: (userId: UserId) => Effect.Effect<ProfileId>;
  /** Applies the patch to the user's profile, inserting it on first use; absent fields are kept. */
  readonly saveProfile: (userId: UserId, patch: ProfilePatch) => Effect.Effect<Profile>;
  /**
   * Creates the user's profile on first use, a resume and its processing original version, or
   * recovers the same creation invocation. Reports whether the original version still needs
   * processing; a different creation for a taken resume ID fails.
   */
  readonly beginResumeCreation: (
    userId: UserId,
    resume: Pick<CreateResumeInput, "resumeId" | "title">,
    creationInvocationId: string,
  ) => Effect.Effect<"processing-required" | "already-processed", ResumeAlreadyExists>;
  /** Marks an extracting resume version failed: extraction ended without its Markdown. */
  readonly failResumeVersion: (resumeVersionId: ResumeVersionId) => Effect.Effect<void>;
  /** Stores an extracting resume version's Markdown; marks its text ready. */
  readonly completeResumeVersion: (
    resumeVersionId: ResumeVersionId,
    markdown: string,
  ) => Effect.Effect<void>;
  /** One of the user's resumes that is not deleted, with its original version's text. */
  readonly findResume: (
    userId: UserId,
    resumeId: ResumeId,
  ) => Effect.Effect<StoredResume & { markdown: string | null }, ResumeNotFound>;
  /** The user's resumes that are not deleted, oldest first, without text. */
  readonly listResumes: (userId: UserId) => Effect.Effect<ReadonlyArray<StoredResume>>;
  /**
   * The profile's non-deleted resumes' original versions with their text status, oldest resume
   * first.
   */
  readonly listResumeVersions: (
    profileId: ProfileId,
  ) => Effect.Effect<ReadonlyArray<StoredResumeVersion>>;
  /** The original versions with ready text of any of the profiles' non-deleted resumes, with their owner. */
  readonly listProfilesReadyResumeVersionIds: (
    profileIds: ReadonlyArray<ProfileId>,
  ) => Effect.Effect<ReadonlyArray<{ profileId: ProfileId; resumeVersionId: ResumeVersionId }>>;
  /** One version of a non-deleted resume with its text; undefined otherwise. */
  readonly getResumeVersion: (
    resumeVersionId: ResumeVersionId,
  ) => Effect.Effect<(StoredResumeVersion & { markdown: string | null }) | undefined>;
  /** Updates only the title; absent, deleted and other-owner resumes are indistinguishable. */
  readonly renameResume: (input: RenameResumeInput) => Effect.Effect<void, ResumeNotFound>;
  /**
   * Soft-deletes one of the user's resumes; repeated deletion succeeds without changing its
   * timestamp. Its matches stop being read; the user's job list and triage are kept.
   */
  readonly softDeleteResume: (
    userId: UserId,
    resumeId: ResumeId,
  ) => Effect.Effect<void, ResumeNotFound>;
}

/** Creation identity and original versions stay atomic. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/profile/ProfileStore",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;
    /** Stored profile columns returned by profile reads and writes. */
    const profileColumns = {
      country: profiles.country,
      employmentTypes: profiles.employmentTypes,
      locationTypes: profiles.locationTypes,
      languages: profiles.languages,
    };

    /** IDs of the user's profile; a subquery, so absent users match nothing. */
    function profileIdsOf(userId: UserId) {
      return db.select({ id: profiles.id }).from(profiles).where(eq(profiles.userId, userId));
    }

    /** Resume columns without text; the text status is its original version's. */
    const resumeSummaryColumns = {
      id: resumes.id,
      title: resumes.title,
      createdAt: resumes.createdAt,
      textStatus: resumeVersions.textStatus,
    };
    const versionColumns = {
      resumeVersionId: resumeVersions.id,
      resumeId: resumes.id,
      profileId: resumes.profileId,
      textStatus: resumeVersions.textStatus,
    };
    const decodeVersion = (row: {
      resumeVersionId: string;
      resumeId: string;
      profileId: string;
      textStatus: TextStatus;
    }) =>
      Effect.all({
        resumeVersionId: decodeResumeVersionId(row.resumeVersionId),
        resumeId: decodeResumeId(row.resumeId),
        profileId: decodeProfileId(row.profileId),
        textStatus: Effect.succeed(row.textStatus),
      });

    /** Joins a resume to its original version. */
    const originalVersion = and(
      eq(resumeVersions.resumeId, resumes.id),
      isNull(resumeVersions.parentId),
    );

    /** The user's resumes that are not deleted. */
    const ownedBy = (userId: UserId) =>
      and(inArray(resumes.profileId, profileIdsOf(userId)), isNull(resumes.deletedAt));

    return Service.of({
      getProfile: Effect.fn("getProfile")(function* (userId) {
        const [row] = yield* db
          .select(profileColumns)
          .from(profiles)
          .where(eq(profiles.userId, userId));
        return row ?? null;
      }, Effect.orDie),
      getProfileId: Effect.fn("getProfileId")(function* (userId) {
        const [row] = yield* profileIdsOf(userId);
        return row && (yield* decodeProfileId(row.id));
      }, Effect.orDie),
      ensureProfileId: Effect.fn("ensureProfileId")(function* (userId) {
        const [row] = yield* db
          .insert(profiles)
          .values({ userId })
          .onConflictDoUpdate({ target: profiles.userId, set: { userId } })
          .returning({ id: profiles.id });
        if (!row) return yield* Effect.die(new Error("Profile insert returned no row"));
        return yield* decodeProfileId(row.id);
      }, Effect.orDie),
      saveProfile: Effect.fn("saveProfile")(function* (userId, patch) {
        const { employmentTypes, locationTypes, ...rest } = patch;
        const columns = {
          ...rest,
          ...(employmentTypes && { employmentTypes: [...employmentTypes] }),
          ...(locationTypes && { locationTypes: [...locationTypes] }),
        };
        // An empty patch still returns the (possibly new) profile: a no-op update yields the row.
        const [row] = yield* db
          .insert(profiles)
          .values({ userId, ...columns })
          .onConflictDoUpdate({ target: profiles.userId, set: { userId, ...columns } })
          .returning(profileColumns);
        if (!row)
          return yield* Effect.die(new Error(`Profile for user ${userId} was not returned`));
        return row;
      }, Effect.orDie),
      beginResumeCreation: Effect.fn("beginResumeCreation")(function* (
        userId,
        { resumeId, title },
        creationInvocationId,
      ) {
        const result = yield* db
          .transaction((tx) =>
            Effect.gen(function* (): Effect.fn.Return<
              "processing-required" | "already-processed" | "conflict",
              EffectDrizzleQueryError | EffectTransactionRollbackError
            > {
              // A no-op update makes RETURNING yield the existing profile on conflict.
              const [profile] = yield* tx
                .insert(profiles)
                .values({ userId })
                .onConflictDoUpdate({ target: profiles.userId, set: { userId } })
                .returning({ id: profiles.id });
              if (!profile)
                return yield* Effect.die(new Error(`Profile for user ${userId} was not returned`));
              const profileId = yield* decodeProfileId(profile.id);
              const inserted = yield* tx
                .insert(resumes)
                .values({ id: resumeId, profileId, title, creationInvocationId })
                .onConflictDoNothing({ target: resumes.id })
                .returning({ id: resumes.id });
              if (!inserted.length) {
                // Read after any concurrent insert commits, so its owner is visible.
                const [existing] = yield* tx
                  .select({ textStatus: resumeVersions.textStatus })
                  .from(resumes)
                  .innerJoin(resumeVersions, eq(resumes.id, resumeVersions.resumeId))
                  .where(
                    and(
                      eq(resumes.id, resumeId),
                      eq(resumes.profileId, profileId),
                      eq(resumes.creationInvocationId, creationInvocationId),
                      eq(resumeVersions.id, originalVersionId(resumeId)),
                      isNull(resumeVersions.parentId),
                    ),
                  );
                if (!existing) return "conflict";
                return existing.textStatus === "extracting"
                  ? "processing-required"
                  : "already-processed";
              }
              const versions = yield* tx
                .insert(resumeVersions)
                .values({
                  id: originalVersionId(resumeId),
                  resumeId,
                  parentId: null,
                  textStatus: "extracting",
                })
                .onConflictDoNothing()
                .returning({ id: resumeVersions.id });
              if (!versions.length) return yield* tx.rollback();
              return "processing-required";
            }),
          )
          .pipe(
            Effect.catchTag("EffectTransactionRollbackError", () =>
              Effect.succeed("conflict" as const),
            ),
            Effect.orDie,
          );
        if (result === "conflict") return yield* new ResumeAlreadyExists({ resumeId });
        return result;
      }),
      failResumeVersion: Effect.fn("failResumeVersion")(function* (resumeVersionId) {
        yield* db
          .update(resumeVersions)
          .set({ textStatus: "failed" as const })
          .where(
            and(
              eq(resumeVersions.id, resumeVersionId),
              eq(resumeVersions.textStatus, "extracting"),
            ),
          );
      }, Effect.orDie),
      completeResumeVersion: Effect.fn("completeResumeVersion")(function* (
        resumeVersionId,
        markdown,
      ) {
        yield* db
          .update(resumeVersions)
          .set({ textStatus: "ready" as const, markdown })
          .where(
            and(
              eq(resumeVersions.id, resumeVersionId),
              eq(resumeVersions.textStatus, "extracting"),
            ),
          );
      }, Effect.orDie),
      findResume: Effect.fn("findResume")(function* (userId, resumeId) {
        const [row] = yield* db
          .select({ ...resumeSummaryColumns, markdown: resumeVersions.markdown })
          .from(resumes)
          .innerJoin(resumeVersions, originalVersion)
          .where(and(eq(resumes.id, resumeId), ownedBy(userId)))
          .pipe(Effect.orDie);
        if (!row) return yield* new ResumeNotFound({ resumeId });
        return {
          ...row,
          id: yield* decodeResumeId(row.id),
          createdAt: DateTime.fromDateUnsafe(row.createdAt),
        };
      }),
      listResumes: Effect.fn("listResumes")(function* (userId) {
        const rows = yield* db
          .select(resumeSummaryColumns)
          .from(resumes)
          .innerJoin(resumeVersions, originalVersion)
          .where(ownedBy(userId))
          .orderBy(asc(resumes.createdAt), asc(resumes.id));
        return yield* Effect.forEach(rows, (row) =>
          Effect.map(decodeResumeId(row.id), (id) => ({
            ...row,
            id,
            createdAt: DateTime.fromDateUnsafe(row.createdAt),
          })),
        );
      }, Effect.orDie),
      listResumeVersions: Effect.fn("listResumeVersions")(function* (profileId) {
        const rows = yield* db
          .select(versionColumns)
          .from(resumes)
          .innerJoin(resumeVersions, originalVersion)
          .where(and(eq(resumes.profileId, profileId), isNull(resumes.deletedAt)))
          .orderBy(asc(resumes.createdAt), asc(resumes.id));
        return yield* Effect.forEach(rows, decodeVersion);
      }, Effect.orDie),
      listProfilesReadyResumeVersionIds: Effect.fn("listProfilesReadyResumeVersionIds")(function* (
        profileIds,
      ) {
        if (profileIds.length === 0) return [];
        const rows = yield* db
          .select({ profileId: resumes.profileId, resumeVersionId: resumeVersions.id })
          .from(resumes)
          .innerJoin(resumeVersions, originalVersion)
          .where(
            and(
              inArray(resumes.profileId, [...profileIds]),
              eq(resumeVersions.textStatus, "ready"),
              isNull(resumes.deletedAt),
            ),
          );
        return yield* Effect.forEach(rows, (row) =>
          Effect.all({
            profileId: decodeProfileId(row.profileId),
            resumeVersionId: decodeResumeVersionId(row.resumeVersionId),
          }),
        );
      }, Effect.orDie),
      getResumeVersion: Effect.fn("getResumeVersion")(function* (resumeVersionId) {
        const [row] = yield* db
          .select({ ...versionColumns, markdown: resumeVersions.markdown })
          .from(resumeVersions)
          .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
          .where(and(eq(resumeVersions.id, resumeVersionId), isNull(resumes.deletedAt)));
        if (!row) return undefined;
        return { ...(yield* decodeVersion(row)), markdown: row.markdown };
      }, Effect.orDie),
      renameResume: Effect.fn("renameResume")(function* ({ userId, resumeId, title }) {
        const renamed = yield* db
          .update(resumes)
          .set({ title })
          .where(and(eq(resumes.id, resumeId), ownedBy(userId)))
          .returning({ id: resumes.id })
          .pipe(Effect.orDie);
        if (!renamed.length) return yield* new ResumeNotFound({ resumeId });
      }),
      softDeleteResume: Effect.fn("softDeleteResume")(function* (userId, resumeId) {
        const deleted = yield* db
          .update(resumes)
          .set({ deletedAt: sql`coalesce(${resumes.deletedAt}, now())` })
          .where(and(eq(resumes.id, resumeId), inArray(resumes.profileId, profileIdsOf(userId))))
          .returning({ id: resumes.id })
          .pipe(Effect.orDie);
        if (!deleted.length) return yield* new ResumeNotFound({ resumeId });
      }),
    });
  }),
);

// Stored data is decoded with the owners' schemas; bad stored data is a defect.
const decodeProfileId = (id: string) =>
  Schema.decodeUnknownEffect(profileIdSchema)(id).pipe(Effect.orDie);
const decodeResumeId = (id: string) =>
  Schema.decodeUnknownEffect(resumeIdSchema)(id).pipe(Effect.orDie);
const decodeResumeVersionId = (id: string) =>
  Schema.decodeUnknownEffect(resumeVersionIdSchema)(id).pipe(Effect.orDie);
