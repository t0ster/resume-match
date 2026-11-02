export * as ProfileStore from "./store";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  type EffectDrizzleQueryError,
  EffectTransactionRollbackError,
} from "drizzle-orm/effect-core";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import type { UserId } from "#lib/auth";
import { profiles, resumeVersions, resumes } from "#packages/db/schema";
import { Database } from "#packages/db/service";
import { type StructuredResume, structuredResumeSchema } from "#packages/structured-resume/schema";

import {
  type CreateResumeInput,
  originalVersionId,
  type Profile,
  ProfileNotFound,
  profileIdSchema,
  type RenameResumeInput,
  type Resume,
  ResumeAlreadyExists,
  type ResumeId,
  resumeIdSchema,
  ResumeNotFound,
  type ResumeSummary,
  type ResumeVersionId,
} from "../schema";

/**
 * Profile and resume persistence. Database failures are defects; methods fail only with the
 * domain errors in `../schema`.
 */
export interface Interface {
  /** The user's stored profile; absent before the user's first profile write or resume. */
  readonly findProfile: (userId: UserId) => Effect.Effect<Profile, ProfileNotFound>;
  /** Replaces the user's profile, inserting it on first use. */
  readonly saveProfile: (userId: UserId, profile: Profile) => Effect.Effect<Profile>;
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
  /** Marks a processing resume version failed: processing ended without a result. */
  readonly failResumeVersion: (resumeVersionId: ResumeVersionId) => Effect.Effect<void>;
  /** Stores a processing resume version's Markdown and structured resume; marks it ready. */
  readonly completeResumeVersion: (
    resumeVersionId: ResumeVersionId,
    markdown: string,
    structured: StructuredResume,
  ) => Effect.Effect<void>;
  /** One of the user's resumes that is not deleted. */
  readonly findResume: (
    userId: UserId,
    resumeId: ResumeId,
  ) => Effect.Effect<Resume, ResumeNotFound>;
  /** The user's resumes that are not deleted, oldest first, without content. */
  readonly listResumes: (userId: UserId) => Effect.Effect<ReadonlyArray<ResumeSummary>>;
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
    const ownedBy = (userId: UserId) =>
      and(inArray(resumes.profileId, profileIdsOf(userId)), isNull(resumes.deletedAt));

    return Service.of({
      findProfile: Effect.fn("findProfile")(function* (userId) {
        const [row] = yield* db
          .select(profileColumns)
          .from(profiles)
          .where(eq(profiles.userId, userId))
          .pipe(Effect.orDie);
        if (!row) return yield* new ProfileNotFound({ userId });
        return row;
      }),
      saveProfile: Effect.fn("saveProfile")(function* (userId, profile) {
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
                  .select({ status: resumeVersions.status })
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
                return existing.status === "processing"
                  ? "processing-required"
                  : "already-processed";
              }
              const versions = yield* tx
                .insert(resumeVersions)
                .values({
                  id: originalVersionId(resumeId),
                  resumeId,
                  parentId: null,
                  status: "processing",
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
          .set({ status: "failed" as const })
          .where(
            and(eq(resumeVersions.id, resumeVersionId), eq(resumeVersions.status, "processing")),
          );
      }, Effect.orDie),
      completeResumeVersion: Effect.fn("completeResumeVersion")(function* (
        resumeVersionId,
        markdown,
        structured,
      ) {
        yield* db
          .update(resumeVersions)
          .set({ status: "ready" as const, markdown, structured })
          .where(
            and(eq(resumeVersions.id, resumeVersionId), eq(resumeVersions.status, "processing")),
          );
      }, Effect.orDie),
      findResume: Effect.fn("findResume")(function* (userId, resumeId) {
        const [row] = yield* db
          .select({
            ...resumeSummaryColumns,
            markdown: resumeVersions.markdown,
            structured: resumeVersions.structured,
          })
          .from(resumes)
          .innerJoin(resumeVersions, originalVersion)
          .where(and(eq(resumes.id, resumeId), ownedBy(userId)))
          .pipe(Effect.orDie);
        if (!row) return yield* new ResumeNotFound({ resumeId });
        const { markdown, structured, createdAt, ...rest } = row;
        const summary = {
          ...rest,
          id: yield* decodeResumeId(rest.id),
          createdAt: DateTime.fromDateUnsafe(createdAt),
        };
        if (summary.status === "processing") return { ...summary, status: "processing" as const };
        if (summary.status === "failed") return { ...summary, status: "failed" as const };
        if (markdown === null || structured === null) {
          return yield* Effect.die(
            new Error(`Ready resume ${summary.id} has no Markdown or structured resume`),
          );
        }
        return {
          ...summary,
          status: "ready" as const,
          markdown,
          structured: yield* decodeStructuredResume(structured),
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

// Stored data is decoded with the owners' schemas; bad stored data is a defect. The structured
// resume holds line IDs, so it is decoded whole (#16).
const decodeProfileId = (id: string) =>
  Schema.decodeUnknownEffect(profileIdSchema)(id).pipe(Effect.orDie);
const decodeResumeId = (id: string) =>
  Schema.decodeUnknownEffect(resumeIdSchema)(id).pipe(Effect.orDie);
const decodeStructuredResume = (value: unknown) =>
  Schema.decodeUnknownEffect(structuredResumeSchema)(value).pipe(Effect.orDie);
