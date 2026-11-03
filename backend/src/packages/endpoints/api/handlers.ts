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
import { JobCatalog } from "#packages/job-catalog/service";
import { JobSearch } from "#packages/job-search/service";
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

const jobSearchHandlers = HttpApiBuilder.group(
  BackendApi,
  "jobSearch",
  Effect.fn(function* (handlers) {
    const jobSearch = yield* JobSearch.Service;
    return handlers.handleAll({
      listLabels: ({ payload }) => jobSearch.listLabels(payload),
      createLabel: ({ payload }) => jobSearch.createLabel(payload),
      setJobLabel: ({ payload }) => jobSearch.setJobLabel(payload),
      setJobSeen: ({ payload }) => jobSearch.setJobSeen(payload),
      setJobStage: ({ payload }) => jobSearch.setJobStage(payload),
      setJobStarred: ({ payload }) => jobSearch.setJobStarred(payload),
      setJobArchived: ({ payload }) => jobSearch.setJobArchived(payload),
      setJobTrashed: ({ payload }) => jobSearch.setJobTrashed(payload),
      deleteJobs: ({ payload }) => jobSearch.deleteJobs(payload),
      emptyTrash: ({ payload }) => jobSearch.emptyTrash(payload),
      setJobNote: ({ payload }) => jobSearch.setJobNote(payload),
      getJob: ({ payload }) => jobSearch.getJob(payload),
      getMatch: ({ payload }) => jobSearch.getMatch(payload),
      listJobEntries: ({ payload }) => jobSearch.listJobEntries(payload),
      importUrls: ({ payload }) => jobSearch.importUrls(payload),
      listImports: ({ payload }) => jobSearch.listImports(payload),
      recomputeMatch: ({ payload }) => jobSearch.recomputeMatch(payload),
    });
  }),
).pipe(Layer.provide(JobSearch.layer));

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
  Layer.provide([profileHandlers, jobCatalogHandlers, jobSearchHandlers, todosHandlers]),
);

export const apiServerLayer = HttpRouter.serve(apiRoutes).pipe(
  Layer.provide(BunHttpServer.layer({ port: settings.apiPort })),
);

/** Runs the API until interrupted; its scope closes the listener. */
export const apiServer = Layer.launch(apiServerLayer);
