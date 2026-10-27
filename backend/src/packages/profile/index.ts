/**
 * User profiles (candidate facts and preferences) and their resumes with titles, Markdown and
 * structured content.
 * Creation returns while processing continues in Restate. Resumes are soft-deleted.
 * Functions take the external user ID; the profile is created with its first write or resume.
 * @packageDocumentation
 */
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { Effect, Schema } from "effect";

import { InvalidInputError, parseInputEffect } from "#lib/errors";
import {
  awaitRestate,
  runStep,
  typedHandler,
  typedService,
  typedWorkflow,
  typedWorkflowHandler,
} from "#lib/restate-effect";
import {
  databaseFailureSchema,
  drizzleQueryErrorSchema,
  isRetryableDatabaseError,
} from "#packages/db/effect-database";
import { pdfToMarkdown } from "#packages/pdf-to-markdown";
import { extractStructuredResume } from "#packages/structured-resume";

import { ProfileStore } from "./lib/store";
export { ProfileStore, profileStoreLayer } from "./lib/store";
import {
  createResumeInputSchema,
  getProfileInputSchema,
  getResumeInputSchema,
  listResumesInputSchema,
  resumeRefSchema,
  updateProfileInputSchema,
  type CreateResumeOutput,
  type DeleteResumeOutput,
  type GetProfileInput,
  type ListResumesInput,
  type Profile,
  type Resume,
  type GetResumeInput,
  type ResumeRef,
  type ResumeSummary,
  type UpdateProfileInput,
} from "./schema";

/** Restate keeps no journal after completion: inputs and step results hold resumes. */
const journalRetention = { seconds: 0 };

/** Profile of a user who has stated nothing yet. */
const emptyProfile: Profile = {
  country: null,
  employmentTypes: [],
  locationTypes: [],
  languages: {},
};

/**
 * The user's candidate facts and preferences; an empty profile for unknown users. Invalid input
 * fails with InvalidInputError.
 */
export const getProfile = Effect.fn("Profile.getProfile")(function* (
  input: GetProfileInput,
): Effect.fn.Return<Profile, InvalidInputError | EffectDrizzleQueryError, ProfileStore> {
  const { userId } = yield* parseInputEffect(getProfileInputSchema, input);
  return (yield* (yield* ProfileStore).findProfile(userId)) ?? emptyProfile;
});

/**
 * Replaces the user's candidate facts and preferences, creating the profile on first use.
 * Invalid input fails with InvalidInputError.
 */
export const updateProfile = Effect.fn("Profile.updateProfile")(function* (
  input: UpdateProfileInput,
): Effect.fn.Return<Profile, InvalidInputError | EffectDrizzleQueryError, ProfileStore> {
  const { userId, ...profile } = yield* parseInputEffect(updateProfileInputSchema, input);
  return yield* (yield* ProfileStore).saveProfile(userId, profile);
});

/**
 * Background processing of one resume's original version, keyed by resume ID (the version reuses
 * it): source → Markdown → structured resume, then marks the version ready.
 */
export const resumeProcessing = typedWorkflow(
  "ResumeProcessing",
  {
    run: typedWorkflowHandler(
      { input: createResumeInputSchema.pick({ source: true }), failure: drizzleQueryErrorSchema },
      Effect.gen(function* () {
        const services = yield* Effect.context<ProfileStore>();

        return (ctx, { source }) =>
          Effect.gen(function* () {
            const markdown =
              "markdown" in source
                ? source.markdown
                : yield* awaitRestate(
                    ctx.run("pdf-to-markdown", () =>
                      pdfToMarkdown(Uint8Array.fromBase64(source.pdfBase64)),
                    ),
                  );
            const structured = yield* awaitRestate(
              ctx.run("extract-structured-resume", () => extractStructuredResume(markdown)),
            );
            const store = yield* ProfileStore;
            yield* runStep(
              ctx,
              "complete-resume",
              store.completeResumeVersion(ctx.key, markdown, structured),
              {
                failure: drizzleQueryErrorSchema,
                isRetryable: isRetryableDatabaseError,
              },
            );
          }).pipe(Effect.provideContext(services));
      }),
    ),
  },
  { journalRetention, ingressPrivate: true },
);

/** A resume ID is already taken; does not reveal its owner's identity. */
export class ResumeAlreadyExists extends Schema.TaggedError<ResumeAlreadyExists>()(
  "ResumeAlreadyExists",
  { resumeId: Schema.String },
) {
  override get message() {
    return `Resume already exists: ${this.resumeId}`;
  }
}

/** Resume creation; callers reuse the creation request ID as the ingress idempotency key. */
export const profileService = typedService(
  "Profile",
  {
    /**
     * Creates a resume with a processing original version for the user, and the user's
     * profile with the first one, then starts {@link resumeProcessing} and returns without
     * waiting. A different creation request for a taken ID fails with {@link ResumeAlreadyExists}.
     */
    createResume: typedHandler(
      {
        input: createResumeInputSchema,
        failure: Schema.Union([ResumeAlreadyExists, ...databaseFailureSchema.members]),
      },
      Effect.gen(function* () {
        const services = yield* Effect.context<ProfileStore>();

        return (ctx, input) =>
          Effect.gen(function* () {
            const { userId, source, ...resume } = input;
            const { resumeId } = resume;
            const store = yield* ProfileStore;
            const result = yield* runStep(
              ctx,
              "insert-processing-resume",
              Effect.gen(function* () {
                const profileId = yield* store.ensureProfile(userId);
                return yield* store.beginResumeCreation(profileId, resume, ctx.request().id);
              }),
              { failure: databaseFailureSchema, isRetryable: isRetryableDatabaseError },
            );
            switch (result.kind) {
              case "conflict":
                // Resume IDs are globally unique; only the original creation can recover an existing insert.
                return yield* new ResumeAlreadyExists({ resumeId });
              case "processing-required":
                ctx.workflowSendClient(resumeProcessing.definition, resumeId).run({ source });
                break;
              case "already-ready":
                // Restate may have forgotten the completed workflow; return its receipt without repeating paid processing.
                break;
            }
            return { resumeId } satisfies CreateResumeOutput;
          }).pipe(Effect.provideContext(services));
      }),
    ),
  },
  { journalRetention },
);

/**
 * One of the user's resumes; undefined when absent, deleted or
 * not owned by the user. Invalid input fails with InvalidInputError.
 */
export const getResume = Effect.fn("Profile.getResume")(function* (
  input: GetResumeInput,
): Effect.fn.Return<Resume | undefined, InvalidInputError | EffectDrizzleQueryError, ProfileStore> {
  const { userId, resumeId } = yield* parseInputEffect(getResumeInputSchema, input);
  return yield* (yield* ProfileStore).findResume(userId, resumeId);
});

/**
 * The user's resumes that are not deleted, oldest first, without resume Markdown or
 * structured resumes. Invalid input fails with InvalidInputError.
 */
export const listResumes = Effect.fn("Profile.listResumes")(function* (
  input: ListResumesInput,
): Effect.fn.Return<ResumeSummary[], InvalidInputError | EffectDrizzleQueryError, ProfileStore> {
  const { userId } = yield* parseInputEffect(listResumesInputSchema, input);
  return yield* (yield* ProfileStore).listResumes(userId);
});

/**
 * Soft-deletes one of the user's resumes; undefined when absent or not owned by the user.
 * Deleting a deleted resume succeeds. Background processing still completes. Its matches leave
 * the job list; jobs and their triage remain. Invalid input fails with InvalidInputError.
 */
export const deleteResume = Effect.fn("Profile.deleteResume")(function* (
  input: ResumeRef,
): Effect.fn.Return<
  DeleteResumeOutput | undefined,
  InvalidInputError | EffectDrizzleQueryError,
  ProfileStore
> {
  const { userId, resumeId } = yield* parseInputEffect(resumeRefSchema, input);
  return (yield* (yield* ProfileStore).softDeleteResume(userId, resumeId))
    ? { resumeId }
    : undefined;
});
