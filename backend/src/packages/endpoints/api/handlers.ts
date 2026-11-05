/**
 * Implements `BackendApi` and serves it on API_PORT. User IDs are supplied by trusted callers,
 * not authenticated here. HttpApi decodes payloads before handlers run; services fail only with
 * the domain errors `BackendApi` declares. Infrastructure failures are defects: HttpApi answers
 * them with an empty 500 and the server logger records the cause.
 *
 * @packageDocumentation
 */
import { BunHttpServer } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { settings } from "#lib/config";
import { JobList } from "#packages/job-list/service";
import { Notes } from "#packages/notes/service";
import { Pipeline } from "#packages/pipeline/service";
import { Postings } from "#packages/postings/service";
import { Profile } from "#packages/profile/service";

import { BackendApi } from "./api";

const profileHandlers = HttpApiBuilder.group(
  BackendApi,
  "profile",
  Effect.fn(function* (handlers) {
    const profile = yield* Profile.Service;
    return handlers.handleAll({
      getProfile: ({ payload }) => profile.getProfile(payload),
      updateProfile: ({ payload }) => profile.updateProfile(payload),
      createResume: ({ payload }) => profile.createResume(payload),
      getResume: ({ payload }) => profile.getResume(payload),
      listResumes: ({ payload }) => profile.listResumes(payload),
      deleteResume: ({ payload }) => profile.deleteResume(payload),
      renameResume: ({ payload }) => profile.renameResume(payload),
    });
  }),
).pipe(Layer.provide(Profile.layer));

const postingsHandlers = HttpApiBuilder.group(
  BackendApi,
  "postings",
  Effect.fn(function* (handlers) {
    const postings = yield* Postings.Service;
    return handlers.handleAll({
      listLatestJobs: () => postings.listLatestJobs(),
    });
  }),
).pipe(Layer.provide(Postings.layer));

const pipelineHandlers = HttpApiBuilder.group(
  BackendApi,
  "pipeline",
  Effect.fn(function* (handlers) {
    const pipeline = yield* Pipeline.Service;
    return handlers.handleAll({
      importUrls: ({ payload }) => pipeline.importUrls(payload),
      listImports: ({ payload }) => pipeline.listImports(payload),
    });
  }),
).pipe(Layer.provide(Pipeline.layer));

const jobListHandlers = HttpApiBuilder.group(
  BackendApi,
  "jobList",
  Effect.fn(function* (handlers) {
    const jobList = yield* JobList.Service;
    return handlers.handleAll({
      listLabels: ({ payload }) => jobList.listLabels(payload),
      createLabel: ({ payload }) => jobList.createLabel(payload),
      setJobLabel: ({ payload }) => jobList.setJobLabel(payload),
      setJobSeen: ({ payload }) => jobList.setJobSeen(payload),
      setJobStage: ({ payload }) => jobList.setJobStage(payload),
      setJobStarred: ({ payload }) => jobList.setJobStarred(payload),
      setJobArchived: ({ payload }) => jobList.setJobArchived(payload),
      setJobTrashed: ({ payload }) => jobList.setJobTrashed(payload),
      deleteJobs: ({ payload }) => jobList.deleteJobs(payload),
      emptyTrash: ({ payload }) => jobList.emptyTrash(payload),
      setJobNote: ({ payload }) => jobList.setJobNote(payload),
      getJobEntry: ({ payload }) => jobList.getJobEntry(payload),
      getMatch: ({ payload }) => jobList.getMatch(payload),
      listJobEntries: ({ payload }) => jobList.listJobEntries(payload),
    });
  }),
).pipe(Layer.provide(JobList.layer));

const notesHandlers = HttpApiBuilder.group(
  BackendApi,
  "notes",
  Effect.fn(function* (handlers) {
    const notes = yield* Notes.Service;
    return handlers.handleAll({
      listNotes: ({ payload }) => notes.listNotes(payload),
      getNote: ({ payload }) => notes.getNote(payload),
      createNote: ({ payload }) => notes.createNote(payload),
      updateNote: ({ payload }) => notes.updateNote(payload),
      setNoteTag: ({ payload }) => notes.setNoteTag(payload),
      deleteNote: ({ payload }) => notes.deleteNote(payload),
    });
  }),
).pipe(Layer.provide(Notes.layer));

const apiRoutes = HttpApiBuilder.layer(BackendApi).pipe(
  Layer.provide([
    profileHandlers,
    postingsHandlers,
    pipelineHandlers,
    jobListHandlers,
    notesHandlers,
  ]),
);

export const apiServerLayer = HttpRouter.serve(apiRoutes).pipe(
  Layer.provide(BunHttpServer.layer({ port: settings.apiPort })),
);

/** Runs the API until interrupted; its scope closes the listener. */
export const apiServer = Layer.launch(apiServerLayer);
