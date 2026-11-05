/**
 * User profiles (candidate facts and preferences) and their resumes. Resume creation returns
 * while text extraction continues in Restate; resumes are soft-deleted. Operations take the external
 * user ID; the profile is created with its first write or resume. Infrastructure failures are
 * defects; callers see only the domain errors in `./schema`.
 */
export * as Profile from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import type { UserId } from "#lib/auth";

import { ProfileStore, type StoredResume, type StoredResumeVersion } from "./lib/store";
import { ProfileRestate } from "./restate";
import type * as ProfileSchema from "./schema";

export interface Interface {
  /** The user's candidate facts and preferences; null before the user's first profile write or resume. */
  readonly getProfile: (
    input: ProfileSchema.GetProfileInput,
  ) => Effect.Effect<ProfileSchema.Profile | null>;
  /** Applies a patch to the user's candidate facts and preferences, creating the profile on first write; returns the stored profile. */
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
  /** One of the user's resumes that is not deleted, with its original version's text. */
  readonly getResume: (
    input: ProfileSchema.ResumeRef,
  ) => Effect.Effect<StoredResume & { markdown: string | null }, ProfileSchema.ResumeNotFound>;
  /** The user's resumes that are not deleted, oldest first, without text; empty for unknown users. */
  readonly listResumes: (
    input: ProfileSchema.ListResumesInput,
  ) => Effect.Effect<ReadonlyArray<StoredResume>>;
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
  readonly getProfileId: (userId: UserId) => Effect.Effect<ProfileSchema.ProfileId | undefined>;
  /** The user's profile ID, creating an empty profile on first use. */
  readonly ensureProfileId: (userId: UserId) => Effect.Effect<ProfileSchema.ProfileId>;
  /**
   * The profile's non-deleted resumes' original versions with their text status, oldest resume
   * first; job-list maps versions to resumes and scopes by them.
   */
  readonly listResumeVersions: (
    profileId: ProfileSchema.ProfileId,
  ) => Effect.Effect<ReadonlyArray<StoredResumeVersion>>;
  /** The original versions with ready text of any of the profiles' non-deleted resumes, with their owner. */
  readonly listProfilesReadyResumeVersionIds: (
    profileIds: ReadonlyArray<ProfileSchema.ProfileId>,
  ) => Effect.Effect<
    ReadonlyArray<{
      profileId: ProfileSchema.ProfileId;
      resumeVersionId: ProfileSchema.ResumeVersionId;
    }>
  >;
  /**
   * One version of a non-deleted resume with its text; pipeline reads it to structure and match
   * the resume. Its `profileId` is the ownership check. Undefined otherwise.
   */
  readonly getResumeVersion: (
    resumeVersionId: ProfileSchema.ResumeVersionId,
  ) => Effect.Effect<(StoredResumeVersion & { markdown: string | null }) | undefined>;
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
      getProfile: Effect.fn("Profile.getProfile")(({ userId }) => store.getProfile(userId)),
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
      getProfileId: Effect.fn("Profile.getProfileId")((userId) => store.getProfileId(userId)),
      ensureProfileId: Effect.fn("Profile.ensureProfileId")((userId) =>
        store.ensureProfileId(userId),
      ),
      listResumeVersions: Effect.fn("Profile.listResumeVersions")((profileId) =>
        store.listResumeVersions(profileId),
      ),
      listProfilesReadyResumeVersionIds: Effect.fn("Profile.listProfilesReadyResumeVersionIds")(
        (profileIds) => store.listProfilesReadyResumeVersionIds(profileIds),
      ),
      getResumeVersion: Effect.fn("Profile.getResumeVersion")((resumeVersionId) =>
        store.getResumeVersion(resumeVersionId),
      ),
    });
  }),
).pipe(Layer.provide(ProfileStore.layer));

/** Reacts to resume events from profile's durable resume processing. */
export interface ResumeVersionAddedListenerInterface {
  /**
   * Called once a resume version's Markdown is stored, from inside `ResumeProcessing.run`; the
   * Restate transport resolves per invocation, so the listener's Restate calls are journaled.
   */
  readonly resumeVersionAdded: (
    event: ProfileSchema.ResumeVersionAdded,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/** Receives {@link ProfileSchema.ResumeVersionAdded}; provided by the Restate endpoint that serves profile. */
export class ResumeVersionAddedListener extends Context.Service<
  ResumeVersionAddedListener,
  ResumeVersionAddedListenerInterface
>()("resume-match/profile/ResumeVersionAddedListener") {}
