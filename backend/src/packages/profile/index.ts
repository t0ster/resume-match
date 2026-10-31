/**
 * User profiles (candidate facts and preferences) and their resumes. Resume creation returns
 * while processing continues in Restate; resumes are soft-deleted. Operations take the external
 * user ID; the profile is created with its first write or resume. Infrastructure failures are
 * defects; callers see only the domain errors in `./schema`.
 *
 * @packageDocumentation
 */
export * as Profile from "./index";

import { Restate } from "@bravetoaster/restate-effect";
import { Context, Effect, Layer } from "effect";

import { ProfileStore } from "./lib/store";
import { ResumeCreation } from "./restate";
import {
  type CreateResumeInput,
  type CreateResumeOutput,
  type DeleteResumeOutput,
  type GetProfileInput,
  type ListResumesInput,
  type Profile,
  type ProfileNotFound,
  type Resume,
  type ResumeAlreadyExists,
  type ResumeNotFound,
  type ResumeRef,
  type ResumeSummary,
  type UpdateProfileInput,
} from "./schema";

export { ResumeCreation, ResumeProcessing } from "./restate";
export { resumeCreationLayer, resumeProcessingLayer } from "./lib/restate";
export { ProfileStore } from "./lib/store";

/** Profiles and their resumes. */
export class Service extends Context.Service<
  Service,
  {
    /** The user's candidate facts and preferences. */
    getProfile(input: GetProfileInput): Effect.Effect<Profile, ProfileNotFound>;
    /** Replaces the user's candidate facts and preferences; returns the stored profile. */
    updateProfile(input: UpdateProfileInput): Effect.Effect<Profile>;
    /**
     * Creates a resume and returns while it is processed. Retries of one logical request reuse
     * `input.requestId` and receive the first result; a different request for a taken ID conflicts.
     */
    createResume(input: CreateResumeInput): Effect.Effect<CreateResumeOutput, ResumeAlreadyExists>;
    /** One of the user's resumes that is not deleted. */
    getResume(input: ResumeRef): Effect.Effect<Resume, ResumeNotFound>;
    /** The user's resumes that are not deleted, oldest first; empty for unknown users. */
    listResumes(input: ListResumesInput): Effect.Effect<ReadonlyArray<ResumeSummary>>;
    /**
     * Soft-deletes one of the user's resumes; repeats succeed. Its matches leave the job list;
     * jobs, triage and labels remain.
     */
    deleteResume(input: ResumeRef): Effect.Effect<DeleteResumeOutput, ResumeNotFound>;
  }
>()("resume-match/profile/ProfileService") {}

const resumeCreation = Restate.client(ResumeCreation);

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ProfileStore.Service;
    // Captured once: Transport is ingress here, a journaled call inside a Restate handler.
    const transport = yield* Restate.Transport;

    return Service.of({
      getProfile: Effect.fn("Profile.getProfile")(({ userId }) => store.findProfile(userId)),
      updateProfile: Effect.fn("Profile.updateProfile")(({ userId, ...profile }) =>
        store.saveProfile(userId, profile),
      ),
      createResume: Effect.fn("Profile.createResume")(({ requestId, ...input }) =>
        resumeCreation
          .createResume(input, { idempotencyKey: requestId })
          .pipe(
            Effect.catchTag("RestateClientError", Effect.die),
            Effect.provideService(Restate.Transport, transport),
          ),
      ),
      getResume: Effect.fn("Profile.getResume")(({ userId, resumeId }) =>
        store.findResume(userId, resumeId),
      ),
      listResumes: Effect.fn("Profile.listResumes")(({ userId }) => store.listResumes(userId)),
      deleteResume: Effect.fn("Profile.deleteResume")(({ userId, resumeId }) =>
        store.softDeleteResume(userId, resumeId),
      ),
    });
  }),
).pipe(Layer.provide(ProfileStore.layer));
