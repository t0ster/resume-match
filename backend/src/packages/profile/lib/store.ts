export * as ProfileStore from "./store";

import { and, asc, eq, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import type { UserId } from "#lib/auth";
import { Database } from "#packages/db/service";
import { jobIdSchema } from "#packages/structured-job/schema";

import {
  type CreateResumeInput,
  type CreateResumeVersionInput,
  type MatchingScope,
  type ResumeVersionRef,
  type SetMatchingStoppedInput,
  type GlobalMatchingEnabled,
  OriginalVersionNotDeletable,
  originalVersionId,
  originalVersionTitle,
  type Profile,
  type ProfilePatch,
  type ProfileId,
  profileIdSchema,
  type RenameResumeInput,
  type RenameResumeVersionInput,
  ResumeAlreadyExists,
  type ResumeVersionAdded,
  ResumeVersionNotEditable,
  type UpdateResumeVersionInput,
  type ResumeId,
  resumeIdSchema,
  ResumeNotFound,
  type ResumeVersionId,
  ResumeVersionAlreadyExists,
  resumeVersionIdSchema,
  ResumeVersionNotFound,
  type TextStatus,
} from "../schema";
import { profiles, resumeVersions, resumes } from "./tables";

/** A resume version of a non-deleted resume, without its text. */
export interface StoredResumeVersion {
  readonly resumeVersionId: ResumeVersionId;
  readonly resumeId: ResumeId;
  readonly profileId: ProfileId;
  /** Null for the original version. */
  readonly parentId: ResumeVersionId | null;
  readonly matchingScope: MatchingScope;
  /** Not matched: created export-only, editable, or `matchingStopped`. */
  readonly nonMatchable: boolean;
  /** Matched before; its text stays fixed. */
  readonly matchingStopped: boolean;
  readonly title: string;
  readonly createdAt: DateTime.Utc;
  readonly textStatus: TextStatus;
}

/**
 * A stored resume: a collection of versions, original first, then oldest first. Its text status
 * is its original version's.
 */
export interface StoredResume {
  readonly id: ResumeId;
  readonly title: string;
  readonly createdAt: DateTime.Utc;
  readonly textStatus: TextStatus;
  readonly versions: ReadonlyArray<StoredResumeVersion>;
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
  /**
   * Inserts an extracting version derived from the original version of one of the user's
   * non-deleted resumes, or recovers the same creation invocation, also after the version was
   * deleted (never undeleted). Reports whether it still needs processing; a different creation
   * for a taken version ID fails.
   */
  readonly beginResumeVersionCreation: (
    userId: UserId,
    version: Pick<
      CreateResumeVersionInput,
      "resumeId" | "resumeVersionId" | "title" | "matchingScope" | "nonMatchable"
    >,
    creationInvocationId: string,
  ) => Effect.Effect<
    "processing-required" | "already-processed",
    ResumeNotFound | ResumeVersionAlreadyExists
  >;
  /**
   * Soft-deletes one of the user's derived versions of a non-deleted resume and clears its
   * markdown; repeated deletion succeeds.
   */
  readonly deleteResumeVersion: (
    userId: UserId,
    resumeVersionId: ResumeVersionId,
  ) => Effect.Effect<void, ResumeVersionNotFound | OriginalVersionNotDeletable>;
  /**
   * Replaces the Markdown of one of the user's non-matchable versions with ready text and, unless
   * it stays non-matchable, makes it matchable with the given scope; returns its identity, also on
   * a replay after the write.
   */
  readonly updateResumeVersion: (
    input: UpdateResumeVersionInput,
  ) => Effect.Effect<ResumeVersionAdded, ResumeVersionNotFound | ResumeVersionNotEditable>;
  /** Marks an extracting resume version failed: extraction ended without its Markdown. */
  readonly failResumeVersion: (resumeVersionId: ResumeVersionId) => Effect.Effect<void>;
  /** Stores an extracting resume version's Markdown; marks its text ready. */
  readonly completeResumeVersion: (
    resumeVersionId: ResumeVersionId,
    markdown: string,
  ) => Effect.Effect<void>;
  /** One of the user's resumes that is not deleted. */
  readonly findResume: (
    userId: UserId,
    resumeId: ResumeId,
  ) => Effect.Effect<StoredResume, ResumeNotFound>;
  /** The user's resumes that are not deleted, oldest first. */
  readonly listResumes: (userId: UserId) => Effect.Effect<ReadonlyArray<StoredResume>>;
  /**
   * The versions of the profile's non-deleted resumes with their text status: oldest resume
   * first, original first, then oldest version.
   */
  readonly listResumeVersions: (
    profileId: ProfileId,
  ) => Effect.Effect<ReadonlyArray<StoredResumeVersion>>;
  /** The matchable versions with ready text of any of the profiles' non-deleted resumes, with their owner. */
  readonly listProfilesMatchableResumeVersionIds: (
    profileIds: ReadonlyArray<ProfileId>,
  ) => Effect.Effect<
    ReadonlyArray<Pick<StoredResumeVersion, "profileId" | "resumeVersionId" | "matchingScope">>
  >;
  /** One version of a non-deleted resume with its text; undefined otherwise. */
  readonly getResumeVersion: (
    resumeVersionId: ResumeVersionId,
  ) => Effect.Effect<(StoredResumeVersion & { markdown: string | null }) | undefined>;
  /** One of the profile's versions' and its resume's titles, also after either was deleted; undefined otherwise. */
  readonly findResumeVersionTitles: (
    profileId: ProfileId,
    resumeVersionId: ResumeVersionId,
  ) => Effect.Effect<{ resumeTitle: string; title: string } | undefined>;
  /** Updates only the title; absent, deleted and other-owner resumes are indistinguishable. */
  readonly renameResume: (input: RenameResumeInput) => Effect.Effect<void, ResumeNotFound>;

  readonly renameResumeVersion: (
    input: RenameResumeVersionInput,
  ) => Effect.Effect<void, ResumeVersionNotFound>;
  /**
   * Promotes an owned non-deleted matchable version; returns its identity also on a replay after
   * the write. A non-matchable version is not found.
   */
  readonly enableGlobalMatching: (
    input: ResumeVersionRef,
  ) => Effect.Effect<GlobalMatchingEnabled, ResumeVersionNotFound>;
  /**
   * Stops or resumes an owned non-deleted version's matching; repeats succeed. An export-only
   * version is not found.
   */
  readonly setMatchingStopped: (
    input: SetMatchingStoppedInput,
  ) => Effect.Effect<ResumeVersionAdded, ResumeVersionNotFound>;
  /**
   * Soft-deletes one of the user's resumes; repeated deletion succeeds without changing its
   * timestamp. Its matches stop being read; the user's job list and triage are kept.
   */
  readonly softDeleteResume: (
    userId: UserId,
    resumeId: ResumeId,
  ) => Effect.Effect<void, ResumeNotFound>;
}

/** Profile's tables: profiles, resumes and resume versions. A resume and its original version are created together. */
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

    /** Resume columns; the text status is its original version's. */
    const resumeColumns = {
      id: resumes.id,
      title: resumes.title,
      createdAt: resumes.createdAt,
      textStatus: resumeVersions.textStatus,
    };
    const versionColumns = {
      resumeVersionId: resumeVersions.id,
      resumeId: resumes.id,
      profileId: resumes.profileId,
      parentId: resumeVersions.parentId,
      targetJobId: resumeVersions.targetJobId,
      nonMatchable: resumeVersions.nonMatchable,
      matchingStoppedAt: resumeVersions.matchingStoppedAt,
      title: resumeVersions.title,
      createdAt: resumeVersions.createdAt,
      textStatus: resumeVersions.textStatus,
    };
    const decodeVersion = (row: {
      resumeVersionId: string;
      resumeId: string;
      profileId: string;
      parentId: string | null;
      targetJobId: string | null;
      nonMatchable: boolean;
      matchingStoppedAt: Date | null;
      title: string;
      createdAt: Date;
      textStatus: TextStatus;
    }) =>
      Effect.all({
        resumeVersionId: decodeResumeVersionId(row.resumeVersionId),
        resumeId: decodeResumeId(row.resumeId),
        profileId: decodeProfileId(row.profileId),
        parentId:
          row.parentId === null ? Effect.succeed(null) : decodeResumeVersionId(row.parentId),
        matchingScope: decodeMatchingScope(row.targetJobId),
        nonMatchable: Effect.succeed(row.nonMatchable),
        matchingStopped: Effect.succeed(row.matchingStoppedAt !== null),
        title: Effect.succeed(row.title),
        createdAt: Effect.succeed(DateTime.fromDateUnsafe(row.createdAt)),
        textStatus: Effect.succeed(row.textStatus),
      });

    /** Oldest resume first, original first, then oldest version. */
    const versionOrder = [
      asc(resumes.createdAt),
      asc(resumes.id),
      asc(isNotNull(resumeVersions.parentId)),
      asc(resumeVersions.createdAt),
      asc(resumeVersions.id),
    ];

    /** Non-deleted versions of non-deleted resumes matching `where`: oldest resume first, original first, then oldest version. */
    const listVersions = (where: SQL | undefined) =>
      db
        .select(versionColumns)
        .from(resumeVersions)
        .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
        .where(and(where, isNull(resumes.deletedAt), isNull(resumeVersions.deletedAt)))
        .orderBy(...versionOrder)
        .pipe(Effect.flatMap(Effect.forEach(decodeVersion)));

    /** Groups versions by resume ID, keeping their order. */
    const versionsByResume = (versions: ReadonlyArray<StoredResumeVersion>) =>
      Map.groupBy(versions, ({ resumeId }) => resumeId as string);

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
            Effect.gen(function* () {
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
                  title: originalVersionTitle,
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
      beginResumeVersionCreation: Effect.fn("beginResumeVersionCreation")(function* (
        userId,
        { resumeId, resumeVersionId, title, matchingScope, nonMatchable = false },
        creationInvocationId,
      ) {
        const parentId = originalVersionId(resumeId);
        // Insert only under an owned, non-deleted resume; a retry finds its own row.
        const inserted = yield* db
          .insert(resumeVersions)
          .select(
            db
              .select({
                id: sql<string>`${resumeVersionId}`.as("id"),
                resumeId: resumes.id,
                parentId: sql<string>`${parentId}`.as("parent_id"),
                targetJobId: sql<
                  string | null
                >`${matchingScope.kind === "job" ? matchingScope.jobId : null}`.as("target_job_id"),
                nonMatchable: sql<boolean>`${nonMatchable}`.as("non_matchable"),
                title: sql<string>`${title}`.as("title"),
                textStatus: sql<TextStatus>`'extracting'`.as("text_status"),
                creationInvocationId: sql<string>`${creationInvocationId}`.as(
                  "creation_invocation_id",
                ),
              })
              .from(resumes)
              .where(and(eq(resumes.id, resumeId), ownedBy(userId))),
          )
          .onConflictDoNothing({ target: resumeVersions.id })
          .returning({ id: resumeVersions.id })
          .pipe(Effect.orDie);
        if (inserted.length) return "processing-required";
        // Read after any concurrent insert commits, so its owner is visible.
        const [existing] = yield* db
          .select({ textStatus: resumeVersions.textStatus, deletedAt: resumeVersions.deletedAt })
          .from(resumeVersions)
          .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
          .where(
            and(
              eq(resumeVersions.id, resumeVersionId),
              eq(resumes.id, resumeId),
              eq(resumeVersions.creationInvocationId, creationInvocationId),
              ownedBy(userId),
            ),
          )
          .pipe(Effect.orDie);
        if (existing)
          return existing.textStatus === "extracting" && existing.deletedAt === null
            ? "processing-required"
            : "already-processed";
        const [resume] = yield* db
          .select({ id: resumes.id })
          .from(resumes)
          .where(and(eq(resumes.id, resumeId), ownedBy(userId)))
          .pipe(Effect.orDie);
        if (!resume) return yield* new ResumeNotFound({ resumeId });
        return yield* new ResumeVersionAlreadyExists({ resumeVersionId });
      }),
      deleteResumeVersion: Effect.fn("deleteResumeVersion")(function* (userId, resumeVersionId) {
        const owned = and(
          eq(resumeVersions.id, resumeVersionId),
          inArray(
            resumeVersions.resumeId,
            db.select({ id: resumes.id }).from(resumes).where(ownedBy(userId)),
          ),
        );
        const deleted = yield* db
          .update(resumeVersions)
          .set({ deletedAt: sql`coalesce(${resumeVersions.deletedAt}, now())`, markdown: null })
          .where(and(owned, isNotNull(resumeVersions.parentId)))
          .returning({ id: resumeVersions.id })
          .pipe(Effect.orDie);
        if (deleted.length) return;
        const [original] = yield* db
          .select({ id: resumeVersions.id })
          .from(resumeVersions)
          .where(and(owned, isNull(resumeVersions.parentId)))
          .pipe(Effect.orDie);
        if (original) return yield* new OriginalVersionNotDeletable({ resumeVersionId });
        return yield* new ResumeVersionNotFound({ resumeVersionId });
      }),
      updateResumeVersion: Effect.fn("updateResumeVersion")(function* ({
        userId,
        resumeVersionId,
        source: { markdown },
        matchingScope,
        nonMatchable,
      }) {
        const targetJobId = matchingScope.kind === "job" ? matchingScope.jobId : null;
        const owned = and(
          eq(resumeVersions.id, resumeVersionId),
          isNull(resumeVersions.deletedAt),
          inArray(
            resumeVersions.resumeId,
            db.select({ id: resumes.id }).from(resumes).where(ownedBy(userId)),
          ),
        );
        const identity = (row: { resumeId: string }) =>
          Effect.gen(function* () {
            const [owner] = yield* profileIdsOf(userId);
            if (!owner) return yield* Effect.die(new Error("Updated version has no profile"));
            return {
              profileId: yield* decodeProfileId(owner.id),
              resumeId: yield* decodeResumeId(row.resumeId),
              resumeVersionId,
            };
          });
        const [updated] = yield* db
          .update(resumeVersions)
          .set({ markdown, nonMatchable, targetJobId })
          .where(
            and(
              owned,
              eq(resumeVersions.nonMatchable, true),
              isNull(resumeVersions.matchingStoppedAt),
              eq(resumeVersions.textStatus, "ready"),
            ),
          )
          .returning({ resumeId: resumeVersions.resumeId })
          .pipe(Effect.orDie);
        if (updated) return yield* identity(updated).pipe(Effect.orDie);
        const [current] = yield* db
          .select({
            resumeId: resumeVersions.resumeId,
            nonMatchable: resumeVersions.nonMatchable,
            markdown: resumeVersions.markdown,
            targetJobId: resumeVersions.targetJobId,
          })
          .from(resumeVersions)
          .where(owned)
          .pipe(Effect.orDie);
        if (!current) return yield* new ResumeVersionNotFound({ resumeVersionId });
        // A replay of the step that made it matchable finds the same write.
        if (
          !nonMatchable &&
          !current.nonMatchable &&
          current.markdown === markdown &&
          current.targetJobId === targetJobId
        )
          return yield* identity(current).pipe(Effect.orDie);
        return yield* new ResumeVersionNotEditable({ resumeVersionId });
      }),
      failResumeVersion: Effect.fn("failResumeVersion")(function* (resumeVersionId) {
        yield* db
          .update(resumeVersions)
          .set({ textStatus: "failed" as const })
          .where(
            and(
              eq(resumeVersions.id, resumeVersionId),
              eq(resumeVersions.textStatus, "extracting"),
              isNull(resumeVersions.deletedAt),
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
              isNull(resumeVersions.deletedAt),
            ),
          );
      }, Effect.orDie),
      findResume: Effect.fn("findResume")(function* (userId, resumeId) {
        const [row] = yield* db
          .select(resumeColumns)
          .from(resumes)
          .innerJoin(resumeVersions, originalVersion)
          .where(and(eq(resumes.id, resumeId), ownedBy(userId)))
          .pipe(Effect.orDie);
        if (!row) return yield* new ResumeNotFound({ resumeId });
        const versions = yield* listVersions(eq(resumeVersions.resumeId, resumeId)).pipe(
          Effect.orDie,
        );
        return {
          ...row,
          id: yield* decodeResumeId(row.id),
          createdAt: DateTime.fromDateUnsafe(row.createdAt),
          versions,
        };
      }),
      listResumes: Effect.fn("listResumes")(function* (userId) {
        const rows = yield* db
          .select(resumeColumns)
          .from(resumes)
          .innerJoin(resumeVersions, originalVersion)
          .where(ownedBy(userId))
          .orderBy(asc(resumes.createdAt), asc(resumes.id));
        const versions = versionsByResume(
          yield* listVersions(inArray(resumes.profileId, profileIdsOf(userId))),
        );
        return yield* Effect.forEach(rows, (row) =>
          Effect.map(decodeResumeId(row.id), (id) => ({
            ...row,
            id,
            createdAt: DateTime.fromDateUnsafe(row.createdAt),
            versions: versions.get(id) ?? [],
          })),
        );
      }, Effect.orDie),
      listResumeVersions: Effect.fn("listResumeVersions")(function* (profileId) {
        return yield* listVersions(eq(resumes.profileId, profileId));
      }, Effect.orDie),
      listProfilesMatchableResumeVersionIds: Effect.fn("listProfilesMatchableResumeVersionIds")(
        function* (profileIds) {
          if (profileIds.length === 0) return [];
          const rows = yield* db
            .select({
              profileId: resumes.profileId,
              resumeVersionId: resumeVersions.id,
              targetJobId: resumeVersions.targetJobId,
            })
            .from(resumes)
            .innerJoin(resumeVersions, eq(resumeVersions.resumeId, resumes.id))
            .where(
              and(
                inArray(resumes.profileId, [...profileIds]),
                eq(resumeVersions.textStatus, "ready"),
                isNull(resumes.deletedAt),
                isNull(resumeVersions.deletedAt),
                eq(resumeVersions.nonMatchable, false),
              ),
            )
            .orderBy(...versionOrder);
          return yield* Effect.forEach(rows, (row) =>
            Effect.all({
              profileId: decodeProfileId(row.profileId),
              resumeVersionId: decodeResumeVersionId(row.resumeVersionId),
              matchingScope: decodeMatchingScope(row.targetJobId),
            }),
          );
        },
        Effect.orDie,
      ),
      getResumeVersion: Effect.fn("getResumeVersion")(function* (resumeVersionId) {
        const [row] = yield* db
          .select({ ...versionColumns, markdown: resumeVersions.markdown })
          .from(resumeVersions)
          .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
          .where(
            and(
              eq(resumeVersions.id, resumeVersionId),
              isNull(resumes.deletedAt),
              isNull(resumeVersions.deletedAt),
            ),
          );
        if (!row) return undefined;
        return { ...(yield* decodeVersion(row)), markdown: row.markdown };
      }, Effect.orDie),
      findResumeVersionTitles: Effect.fn("findResumeVersionTitles")(function* (
        profileId,
        resumeVersionId,
      ) {
        const [row] = yield* db
          .select({ resumeTitle: resumes.title, title: resumeVersions.title })
          .from(resumeVersions)
          .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
          .where(and(eq(resumeVersions.id, resumeVersionId), eq(resumes.profileId, profileId)));
        return row;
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
      renameResumeVersion: Effect.fn("renameResumeVersion")(function* ({
        userId,
        resumeVersionId,
        title,
      }) {
        const renamed = yield* db
          .update(resumeVersions)
          .set({ title })
          .where(
            and(
              eq(resumeVersions.id, resumeVersionId),
              isNull(resumeVersions.deletedAt),
              inArray(
                resumeVersions.resumeId,
                db.select({ id: resumes.id }).from(resumes).where(ownedBy(userId)),
              ),
            ),
          )
          .returning({ id: resumeVersions.id })
          .pipe(Effect.orDie);
        if (!renamed.length) return yield* new ResumeVersionNotFound({ resumeVersionId });
      }),
      enableGlobalMatching: Effect.fn("enableGlobalMatching")(function* ({
        userId,
        resumeVersionId,
      }) {
        const [version] = yield* db
          .update(resumeVersions)
          .set({ targetJobId: null })
          .where(
            and(
              eq(resumeVersions.id, resumeVersionId),
              isNull(resumeVersions.deletedAt),
              eq(resumeVersions.nonMatchable, false),
              inArray(
                resumeVersions.resumeId,
                db.select({ id: resumes.id }).from(resumes).where(ownedBy(userId)),
              ),
            ),
          )
          .returning({ resumeId: resumeVersions.resumeId })
          .pipe(Effect.orDie);
        if (!version) return yield* new ResumeVersionNotFound({ resumeVersionId });
        const [owner] = yield* profileIdsOf(userId).pipe(Effect.orDie);
        if (!owner) return yield* Effect.die(new Error("Promoted version has no profile"));
        return {
          profileId: yield* decodeProfileId(owner.id),
          resumeId: yield* decodeResumeId(version.resumeId),
          resumeVersionId,
        };
      }),
      setMatchingStopped: Effect.fn("setMatchingStopped")(function* ({
        userId,
        resumeVersionId,
        stopped,
      }) {
        const [version] = yield* db
          .update(resumeVersions)
          .set({
            nonMatchable: stopped,
            matchingStoppedAt: stopped
              ? sql`coalesce(${resumeVersions.matchingStoppedAt}, now())`
              : null,
          })
          .where(
            and(
              eq(resumeVersions.id, resumeVersionId),
              isNull(resumeVersions.deletedAt),
              or(
                eq(resumeVersions.nonMatchable, false),
                isNotNull(resumeVersions.matchingStoppedAt),
              ),
              inArray(
                resumeVersions.resumeId,
                db.select({ id: resumes.id }).from(resumes).where(ownedBy(userId)),
              ),
            ),
          )
          .returning({ resumeId: resumeVersions.resumeId })
          .pipe(Effect.orDie);
        if (!version) return yield* new ResumeVersionNotFound({ resumeVersionId });
        const [owner] = yield* profileIdsOf(userId).pipe(Effect.orDie);
        if (!owner) return yield* Effect.die(new Error("Version has no profile"));
        return {
          profileId: yield* decodeProfileId(owner.id),
          resumeId: yield* decodeResumeId(version.resumeId),
          resumeVersionId,
        };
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

const decodeMatchingScope = (targetJobId: string | null): Effect.Effect<MatchingScope> =>
  targetJobId === null
    ? Effect.succeed({ kind: "global" })
    : Schema.decodeUnknownEffect(jobIdSchema)(targetJobId).pipe(
        Effect.map((jobId): MatchingScope => ({ kind: "job", jobId })),
        Effect.orDie,
      );
