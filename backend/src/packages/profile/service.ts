/**
 * User profiles (candidate facts and preferences) and their resumes. Resume creation returns
 * while processing continues in Restate; resumes are soft-deleted. Operations take the external
 * user ID; the profile is created with its first write or resume. Infrastructure failures are
 * defects; callers see only the domain errors in `./schema`.
 */
export * as Profile from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import type { UserId } from "#lib/auth";
import type { StructuredResume } from "#packages/structured-resume/schema";

import { ProfileStore } from "./lib/store";
import { ProfileRestate } from "./restate";
import type * as ProfileSchema from "./schema";

export interface Interface {
  /** The user's candidate facts and preferences. */
  readonly getProfile: (
    input: ProfileSchema.GetProfileInput,
  ) => Effect.Effect<ProfileSchema.Profile, ProfileSchema.ProfileNotFound>;
  /** Replaces the user's candidate facts and preferences; returns the stored profile. */
  readonly updateProfile: (
    input: ProfileSchema.UpdateProfileInput,
  ) => Effect.Effect<ProfileSchema.Profile>;
  /**
   * Creates a resume and returns while it is processed. Retries of one logical request reuse
   * `input.requestId` and receive the first result; a different request for a taken ID conflicts.
   */
  readonly createResume: (
    input: ProfileSchema.CreateResumeInput,
  ) => Effect.Effect<ProfileSchema.CreateResumeOutput, ProfileSchema.ResumeAlreadyExists>;
  /** One of the user's resumes that is not deleted. */
  readonly getResume: (
    input: ProfileSchema.ResumeRef,
  ) => Effect.Effect<ProfileSchema.Resume, ProfileSchema.ResumeNotFound>;
  /** The user's resumes that are not deleted, oldest first; empty for unknown users. */
  readonly listResumes: (
    input: ProfileSchema.ListResumesInput,
  ) => Effect.Effect<ReadonlyArray<ProfileSchema.ResumeSummary>>;
  /** Changes only the display title of an owned, nondeleted resume. */
  readonly renameResume: (
    input: ProfileSchema.RenameResumeInput,
  ) => Effect.Effect<void, ProfileSchema.ResumeNotFound>;
  /**
   * Soft-deletes one of the user's resumes; repeats succeed. Its matches leave the job list;
   * jobs, triage and labels remain.
   */
  readonly deleteResume: (
    input: ProfileSchema.ResumeRef,
  ) => Effect.Effect<void, ProfileSchema.ResumeNotFound>;
  /** The user's profile ID; undefined before the user's first profile write or resume. */
  readonly findProfileId: (userId: UserId) => Effect.Effect<ProfileSchema.ProfileId | undefined>;
  /**
   * The profile owning a resume version, deleted or not; undefined when the version is absent.
   * shortcut: only matching's job list membership write reads it; job-search drops it in slice 3b.
   */
  readonly findResumeVersionProfileId: (
    resumeVersionId: ProfileSchema.ResumeVersionId,
  ) => Effect.Effect<ProfileSchema.ProfileId | undefined>;
  /** The user's profile ID, creating an empty profile on first use. */
  readonly ensureProfileId: (userId: UserId) => Effect.Effect<ProfileSchema.ProfileId>;
  /**
   * The user's non-deleted resumes whose original version is ready, oldest resume first, with that
   * version; processing and failed resumes are skipped.
   */
  readonly listReadyResumeVersions: (userId: UserId) => Effect.Effect<
    ReadonlyArray<{
      resumeId: ProfileSchema.ResumeId;
      resumeVersionId: ProfileSchema.ResumeVersionId;
    }>
  >;
  /**
   * One of the user's non-deleted resumes: its original version and that version's status;
   * undefined for absent, deleted and other users' resumes.
   */
  readonly findOwnedResumeVersion: (
    userId: UserId,
    resumeId: ProfileSchema.ResumeId,
  ) => Effect.Effect<
    | { resumeVersionId: ProfileSchema.ResumeVersionId; status: "processing" | "ready" | "failed" }
    | undefined
  >;
  /**
   * What matching reads of a resume version: its Markdown and structured resume; undefined unless
   * the version is ready and its resume is not deleted.
   */
  readonly findReadyResumeVersion: (
    resumeVersionId: ProfileSchema.ResumeVersionId,
  ) => Effect.Effect<{ markdown: string; structured: StructuredResume } | undefined>;
}

/** Profiles and their resumes. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/profile/Profile",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ProfileStore.Service;
    // Bound to the process transport (ingress): calls are never journaled, even inside a handler.
    const resumeCreation = Restate.Client.orDie(
      yield* Restate.makeClient(ProfileRestate.ResumeCreation),
    );

    return Service.of({
      getProfile: Effect.fn("Profile.getProfile")(({ userId }) => store.findProfile(userId)),
      updateProfile: Effect.fn("Profile.updateProfile")(({ userId, ...profile }) =>
        store.saveProfile(userId, profile),
      ),
      createResume: Effect.fn("Profile.createResume")(({ requestId, ...input }) =>
        resumeCreation.createResume(input, { idempotencyKey: requestId }),
      ),
      getResume: Effect.fn("Profile.getResume")(({ userId, resumeId }) =>
        store.findResume(userId, resumeId),
      ),
      listResumes: Effect.fn("Profile.listResumes")(({ userId }) => store.listResumes(userId)),
      renameResume: Effect.fn("Profile.renameResume")((input) => store.renameResume(input)),
      deleteResume: Effect.fn("Profile.deleteResume")(({ userId, resumeId }) =>
        store.softDeleteResume(userId, resumeId),
      ),
      findProfileId: Effect.fn("Profile.findProfileId")((userId) => store.findProfileId(userId)),
      findResumeVersionProfileId: Effect.fn("Profile.findResumeVersionProfileId")(
        (resumeVersionId) => store.findResumeVersionProfileId(resumeVersionId),
      ),
      ensureProfileId: Effect.fn("Profile.ensureProfileId")((userId) =>
        store.ensureProfileId(userId),
      ),
      listReadyResumeVersions: Effect.fn("Profile.listReadyResumeVersions")((userId) =>
        store.listReadyResumeVersions(userId),
      ),
      findOwnedResumeVersion: Effect.fn("Profile.findOwnedResumeVersion")((userId, resumeId) =>
        store.findOwnedResumeVersion(userId, resumeId),
      ),
      findReadyResumeVersion: Effect.fn("Profile.findReadyResumeVersion")((resumeVersionId) =>
        store.findReadyResumeVersion(resumeVersionId),
      ),
    });
  }),
).pipe(Layer.provide(ProfileStore.layer));

/** Reacts to resume events from profile's durable resume processing. */
export interface ResumeReadyListenerInterface {
  /**
   * Called once a resume's original version is ready, from inside `ResumeProcessing.run`; the
   * Restate transport resolves per invocation, so the listener's Restate calls are journaled.
   */
  readonly resumeReady: (
    event: ProfileSchema.ResumeReady,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/** Receives {@link ProfileSchema.ResumeReady}; provided by the Restate endpoint that serves profile. */
export class ResumeReadyListener extends Context.Service<
  ResumeReadyListener,
  ResumeReadyListenerInterface
>()("resume-match/profile/ResumeReadyListener") {}
