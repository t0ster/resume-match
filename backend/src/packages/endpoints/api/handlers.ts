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
import { Handjob } from "#packages/handjob/service";
import { JobCatalog } from "#packages/job-catalog/service";
import { JobProcessing } from "#packages/job-processing/service";
import { Profile } from "#packages/profile/service";
import { Todos } from "#packages/todos/service";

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

const jobCatalogHandlers = HttpApiBuilder.group(
  BackendApi,
  "jobCatalog",
  Effect.fn(function* (handlers) {
    const jobCatalog = yield* JobCatalog.Service;
    return handlers.handleAll({
      listLatestJobs: () => jobCatalog.listLatestJobs(),
      prepareJob: ({ payload }) => jobCatalog.prepareJob(payload),
    });
  }),
).pipe(Layer.provide(JobCatalog.layer));

const jobProcessingHandlers = HttpApiBuilder.group(
  BackendApi,
  "jobProcessing",
  Effect.fn(function* (handlers) {
    const jobProcessing = yield* JobProcessing.Service;
    return handlers.handleAll({
      importUrls: ({ payload }) => jobProcessing.importUrls(payload),
      listImports: ({ payload }) => jobProcessing.listImports(payload),
      recomputeMatch: ({ payload }) => jobProcessing.recomputeMatch(payload),
    });
  }),
).pipe(Layer.provide(JobProcessing.layer));

const handjobHandlers = HttpApiBuilder.group(
  BackendApi,
  "handjob",
  Effect.fn(function* (handlers) {
    const handjob = yield* Handjob.Service;
    return handlers.handleAll({
      listLabels: ({ payload }) => handjob.listLabels(payload),
      createLabel: ({ payload }) => handjob.createLabel(payload),
      setJobLabel: ({ payload }) => handjob.setJobLabel(payload),
      setJobSeen: ({ payload }) => handjob.setJobSeen(payload),
      setJobStage: ({ payload }) => handjob.setJobStage(payload),
      setJobStarred: ({ payload }) => handjob.setJobStarred(payload),
      setJobArchived: ({ payload }) => handjob.setJobArchived(payload),
      setJobTrashed: ({ payload }) => handjob.setJobTrashed(payload),
      deleteJobs: ({ payload }) => handjob.deleteJobs(payload),
      emptyTrash: ({ payload }) => handjob.emptyTrash(payload),
      setJobNote: ({ payload }) => handjob.setJobNote(payload),
      getJob: ({ payload }) => handjob.getJob(payload),
      getMatch: ({ payload }) => handjob.getMatch(payload),
      listJobEntries: ({ payload }) => handjob.listJobEntries(payload),
    });
  }),
).pipe(Layer.provide(Handjob.layer));

const todosHandlers = HttpApiBuilder.group(
  BackendApi,
  "todos",
  Effect.fn(function* (handlers) {
    const todos = yield* Todos.Service;
    return handlers.handleAll({
      listTodos: ({ payload }) => todos.listTodos(payload),
      createTodo: ({ payload }) => todos.createTodo(payload),
      setTodoCompleted: ({ payload }) => todos.setTodoCompleted(payload),
      deleteTodo: ({ payload }) => todos.deleteTodo(payload),
    });
  }),
).pipe(Layer.provide(Todos.layer));

const apiRoutes = HttpApiBuilder.layer(BackendApi).pipe(
  Layer.provide([profileHandlers, jobCatalogHandlers, jobProcessingHandlers, handjobHandlers, todosHandlers]),
);

export const apiServerLayer = HttpRouter.serve(apiRoutes).pipe(
  Layer.provide(BunHttpServer.layer({ port: settings.apiPort })),
);

/** Runs the API until interrupted; its scope closes the listener. */
export const apiServer = Layer.launch(apiServerLayer);
