/**
 * User profiles (candidate facts and preferences) and their resumes with titles, Markdown and
 * structured content.
 * Creation returns while processing continues in Restate. Resumes are soft-deleted.
 * Functions take the external user ID; the profile is created with its first write or resume.
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";
import { type Context, Effect, Schema } from "effect";
import { SqlError } from "effect/sql/SqlError";

import { InvalidInputError, parseInputEffect } from "#lib/errors";
import {
  awaitRestate,
  runHandlerEffect,
  runStep,
  typedHandler,
  typedService,
} from "#lib/restate-effect";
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
  type CreateResumeInput,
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

/** Input of `ResumeProcessing/run`; sent only by `Profile/createResume`. */
type ResumeProcessingInput = Pick<CreateResumeInput, "source">;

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
): Effect.fn.Return<Profile, InvalidInputError | SqlError, ProfileStore> {
  const { userId } = yield* parseInputEffect(getProfileInputSchema, input);
  return (yield* (yield* ProfileStore).findProfile(userId)) ?? emptyProfile;
});

/**
 * Replaces the user's candidate facts and preferences, creating the profile on first use.
 * Invalid input fails with InvalidInputError.
 */
export const updateProfile = Effect.fn("Profile.updateProfile")(function* (
  input: UpdateProfileInput,
): Effect.fn.Return<Profile, InvalidInputError | SqlError, ProfileStore> {
  const { userId, ...profile } = yield* parseInputEffect(updateProfileInputSchema, input);
  return yield* (yield* ProfileStore).saveProfile(userId, profile);
});

/**
 * Background processing of one resume's original version, keyed by resume ID (the version reuses
 * it): source → Markdown → structured resume, then marks the version ready.
 */
export const resumeProcessing: restate.WorkflowDefinition<
  "ResumeProcessing",
  {
    run: (ctx: restate.WorkflowContext, input: ResumeProcessingInput) => Promise<void>;
  }
> = { name: "ResumeProcessing" };

/** Bind background resume processing to the same startup store as profile creation. */
export function bindResumeProcessing(
  services: Context.Context<ProfileStore>,
): typeof resumeProcessing {
  return restate.workflow({
    name: resumeProcessing.name,
    handlers: {
      run: (ctx: restate.WorkflowContext, { source }: ResumeProcessingInput): Promise<void> =>
        runHandlerEffect(
          ctx,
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
                failure: SqlError,
                isRetryable: (error) => error.isRetryable,
              },
            );
          }),
          SqlError,
          services,
        ),
    },
    options: { journalRetention, ingressPrivate: true },
  });
}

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
      { input: createResumeInputSchema, failure: Schema.Union([ResumeAlreadyExists, SqlError]) },
      function* (ctx, input) {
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
          { failure: SqlError, isRetryable: (error) => error.isRetryable },
        );
        switch (result.kind) {
          case "conflict":
            // Resume IDs are globally unique; only the original creation can recover an existing insert.
            return yield* new ResumeAlreadyExists({ resumeId });
          case "processing-required":
            ctx.workflowSendClient(resumeProcessing, resumeId).run({ source });
            break;
          case "already-ready":
            // Restate may have forgotten the completed workflow; return its receipt without repeating paid processing.
            break;
        }
        return { resumeId } satisfies CreateResumeOutput;
      },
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
): Effect.fn.Return<Resume | undefined, InvalidInputError | SqlError, ProfileStore> {
  const { userId, resumeId } = yield* parseInputEffect(getResumeInputSchema, input);
  return yield* (yield* ProfileStore).findResume(userId, resumeId);
});

/**
 * The user's resumes that are not deleted, oldest first, without resume Markdown or
 * structured resumes. Invalid input fails with InvalidInputError.
 */
export const listResumes = Effect.fn("Profile.listResumes")(function* (
  input: ListResumesInput,
): Effect.fn.Return<ResumeSummary[], InvalidInputError | SqlError, ProfileStore> {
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
): Effect.fn.Return<DeleteResumeOutput | undefined, InvalidInputError | SqlError, ProfileStore> {
  const { userId, resumeId } = yield* parseInputEffect(resumeRefSchema, input);
  return (yield* (yield* ProfileStore).softDeleteResume(userId, resumeId))
    ? { resumeId }
    : undefined;
});
