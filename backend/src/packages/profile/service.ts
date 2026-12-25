/**
 * User profiles (candidate facts and preferences) and their resumes. Resume and version creation
 * return while text extraction continues in Restate; resumes and derived versions are
 * soft-deleted; repeated deletion succeeds and a deleted ID stays reserved. Operations take the
 * external user ID; the profile is created with its first write or resume. Infrastructure failures
 * are defects; callers see only the domain errors in `./schema`.
 */
export * as Profile from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import type { UserId } from "#lib/auth";

import { ProfileStore, type StoredResume, type StoredResumeVersion } from "./lib/store";
import { ProfileRestate } from "./restate";
import type * as ProfileSchema from "./schema";

export type { StoredResume, StoredResumeVersion } from "./lib/store";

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
  /**
   * Creates a version derived from the original version of the user's resume and returns while it
   * is processed. Retries of one logical request reuse `input.requestId` and receive the first ID.
   */
  readonly createResumeVersion: (
    input: ProfileSchema.CreateResumeVersionInput,
  ) => Effect.Effect<
    ProfileSchema.CreateResumeVersionOutput,
    ProfileSchema.ResumeNotFound | ProfileSchema.ResumeVersionAlreadyExists
  >;
  /**
   * One-way promotion to global matching; repeats succeed, existing analysis and matches stay. A
   * non-matchable version is not found: `updateResumeVersion` makes an export-only one
   * matchable, and `setMatchingStopped` resumes a stopped one.
   */
  readonly enableGlobalMatching: (
    input: ProfileSchema.ResumeVersionRef,
  ) => Effect.Effect<void, ProfileSchema.ResumeVersionNotFound>;
  /**
   * Replaces the Markdown of one of the user's export-only versions with ready text. With
   * `nonMatchable: false` it also becomes matchable with `matchingScope` (one-way): it is then
   * analyzed and matched, and its text is fixed.
   */
  readonly updateResumeVersion: (
    input: ProfileSchema.UpdateResumeVersionInput,
  ) => Effect.Effect<
    void,
    ProfileSchema.ResumeVersionNotFound | ProfileSchema.ResumeVersionNotEditable
  >;
  /**
   * Stops a version's matching (its stored matches stay and still score the job list) or resumes
   * it, computing only what is missing; repeats succeed. An export-only version is not found.
   */
  readonly setMatchingStopped: (
    input: ProfileSchema.SetMatchingStoppedInput,
  ) => Effect.Effect<void, ProfileSchema.ResumeVersionNotFound>;
  /**
   * Soft-deletes one of the user's derived versions; repeats succeed, its matches are no longer
   * read and its ID stays reserved forever. An original version goes only with its resume.
   */
  readonly deleteResumeVersion: (
    input: ProfileSchema.ResumeVersionRef,
  ) => Effect.Effect<
    void,
    ProfileSchema.ResumeVersionNotFound | ProfileSchema.OriginalVersionNotDeletable
  >;
  /** One of the user's resumes that is not deleted, with its versions. */
  readonly getResume: (
    input: ProfileSchema.ResumeRef,
  ) => Effect.Effect<StoredResume, ProfileSchema.ResumeNotFound>;
  /**
   * The user's resumes that are not deleted with their versions, oldest first; empty for unknown
   * users.
   */
  readonly listResumes: (
    input: ProfileSchema.ListResumesInput,
  ) => Effect.Effect<ReadonlyArray<StoredResume>>;
  /** Changes only the display title of an owned, non-deleted resume. */
  readonly renameResume: (
    input: ProfileSchema.RenameResumeInput,
  ) => Effect.Effect<void, ProfileSchema.ResumeNotFound>;
  /**
   * Changes only the title of a version of an owned, non-deleted resume, the original included;
   * absent, other users' and deleted resumes' versions are not found alike.
   */
  readonly renameResumeVersion: (
    input: ProfileSchema.RenameResumeVersionInput,
  ) => Effect.Effect<void, ProfileSchema.ResumeVersionNotFound>;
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
   * The versions of the profile's non-deleted resumes with their text status: oldest resume
   * first, original first, then oldest version; job-list maps versions to resumes and scopes by
   * them.
   */
  readonly listResumeVersions: (
    profileId: ProfileSchema.ProfileId,
  ) => Effect.Effect<ReadonlyArray<StoredResumeVersion>>;
  /** The matchable versions with ready text of any of the profiles' non-deleted resumes, with their owner. */
  readonly listProfilesMatchableResumeVersionIds: (
    profileIds: ReadonlyArray<ProfileSchema.ProfileId>,
  ) => Effect.Effect<
    ReadonlyArray<{
      profileId: ProfileSchema.ProfileId;
      resumeVersionId: ProfileSchema.ResumeVersionId;
      matchingScope: ProfileSchema.MatchingScope;
    }>
  >;
  /**
   * One version of a non-deleted resume with its text; pipeline reads it to structure and match
   * the resume. Its `profileId` is the ownership check. Undefined otherwise.
   */
  readonly getResumeVersion: (
    resumeVersionId: ProfileSchema.ResumeVersionId,
  ) => Effect.Effect<(StoredResumeVersion & { markdown: string | null }) | undefined>;
  /**
   * One of the profile's versions' and its resume's titles, also after either was deleted;
   * job-list names the version a job was applied with. Undefined otherwise.
   */
  readonly getResumeVersionTitles: (
    profileId: ProfileSchema.ProfileId,
    resumeVersionId: ProfileSchema.ResumeVersionId,
  ) => Effect.Effect<{ resumeTitle: string; title: string } | undefined>;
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
    const resumeMatching = Restate.Client.orDie(
      yield* Restate.makeClient(ProfileRestate.ResumeMatching),
    );

    return Service.of({
      getProfile: Effect.fn("Profile.getProfile")(({ userId }) => store.getProfile(userId)),
      updateProfile: Effect.fn("Profile.updateProfile")(({ userId, ...profile }) =>
        store.saveProfile(userId, profile),
      ),
      createResume: Effect.fn("Profile.createResume")(({ requestId, ...input }) =>
        resumeCreation.createResume(input, { idempotencyKey: requestId }),
      ),
      createResumeVersion: Effect.fn("Profile.createResumeVersion")(({ requestId, ...input }) =>
        resumeCreation.createResumeVersion(input, { idempotencyKey: requestId }),
      ),
      enableGlobalMatching: Effect.fn("Profile.enableGlobalMatching")((input) =>
        resumeMatching.enableGlobalMatching(input),
      ),
      updateResumeVersion: Effect.fn("Profile.updateResumeVersion")((input) =>
        resumeMatching.updateResumeVersion(input),
      ),
      setMatchingStopped: Effect.fn("Profile.setMatchingStopped")((input) =>
        resumeMatching.setMatchingStopped(input),
      ),
      // shortcut: soft delete leaves the version's pipeline and job-list rows, unread since every
      // read starts from profile's versions; add a delete event if they must be reclaimed.
      deleteResumeVersion: Effect.fn("Profile.deleteResumeVersion")(({ userId, resumeVersionId }) =>
        store.deleteResumeVersion(userId, resumeVersionId),
      ),
      getResume: Effect.fn("Profile.getResume")(({ userId, resumeId }) =>
        store.findResume(userId, resumeId),
      ),
      listResumes: Effect.fn("Profile.listResumes")(({ userId }) => store.listResumes(userId)),
      renameResume: Effect.fn("Profile.renameResume")((input) => store.renameResume(input)),
      renameResumeVersion: Effect.fn("Profile.renameResumeVersion")((input) =>
        store.renameResumeVersion(input),
      ),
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
      listProfilesMatchableResumeVersionIds: Effect.fn(
        "Profile.listProfilesMatchableResumeVersionIds",
      )((profileIds) => store.listProfilesMatchableResumeVersionIds(profileIds)),
      getResumeVersion: Effect.fn("Profile.getResumeVersion")((resumeVersionId) =>
        store.getResumeVersion(resumeVersionId),
      ),
      getResumeVersionTitles: Effect.fn("Profile.getResumeVersionTitles")(
        (profileId, resumeVersionId) => store.findResumeVersionTitles(profileId, resumeVersionId),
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

/** Receives a durable promotion, independently of text extraction and analysis. */
export class GlobalMatchingEnabledListener extends Context.Service<
  GlobalMatchingEnabledListener,
  {
    readonly globalMatchingEnabled: (
      event: ProfileSchema.GlobalMatchingEnabled,
    ) => Effect.Effect<void, never, Restate.Transport>;
  }
>()("resume-match/profile/GlobalMatchingEnabledListener") {}
