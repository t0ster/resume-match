/**
 * Implements `BackendApi` and serves it on API_PORT. User IDs are supplied by trusted callers,
 * not authenticated here. HttpApi decodes payloads before handlers run; services fail only with
 * the domain errors `BackendApi` declares, and treat infrastructure failures as defects.
 *
 * @packageDocumentation
 */
import { BunHttpServer } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder, HttpApiError } from "effect/http-api";

import { settings } from "#lib/config";
import { isRetryableDatabaseError } from "#packages/db/effect-database";
import { Handjob } from "#packages/handjob";
import { JobProcessing } from "#packages/job-processing";
import { Profile } from "#packages/profile/service";

import { BackendApi, InfrastructureFailures } from "./api";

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
    });
  }),
).pipe(Layer.provide(Profile.layer));

const jobProcessingHandlers = HttpApiBuilder.group(
  BackendApi,
  "jobProcessing",
  Effect.fn(function* (handlers) {
    const jobProcessing = yield* JobProcessing.Service;
    return handlers.handleAll({
      listLatestJobs: () => jobProcessing.listLatestJobs(),
      importUrls: ({ payload }) => jobProcessing.importUrls(payload),
      listImports: ({ payload }) => jobProcessing.listImports(payload),
      matchJob: ({ payload }) => jobProcessing.matchJob(payload),
      prepareJob: ({ payload }) => jobProcessing.prepareJob(payload),
    });
  }),
);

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
      setJobHidden: ({ payload }) => handjob.setJobHidden(payload),
      setJobNote: ({ payload }) => handjob.setJobNote(payload),
      getJob: ({ payload }) => handjob.getJob(payload),
      getMatch: ({ payload }) => handjob.getMatch(payload),
      listJobEntries: ({ payload }) => handjob.listJobEntries(payload),
    });
  }),
);

const infrastructureFailuresLayer = Layer.succeed(InfrastructureFailures, (httpEffect) =>
  httpEffect.pipe(
    Effect.catchDefect((defect) =>
      Effect.logError("Backend API request failed").pipe(
        Effect.annotateLogs("errorType", defect instanceof Error ? defect.name : typeof defect),
        Effect.andThen(
          Effect.fail(
            isRetryableDatabaseError(defect)
              ? new HttpApiError.ServiceUnavailable()
              : new HttpApiError.InternalServerError(),
          ),
        ),
      ),
    ),
  ),
);

const apiRoutes = HttpApiBuilder.layer(BackendApi).pipe(
  Layer.provide([profileHandlers, jobProcessingHandlers, handjobHandlers]),
  Layer.provide(infrastructureFailuresLayer),
);

export const apiServerLayer = HttpRouter.serve(apiRoutes).pipe(
  Layer.provide(BunHttpServer.layer({ port: settings.apiPort })),
);

/** Runs the API until interrupted; its scope closes the listener. */
export const apiServer = Layer.launch(apiServerLayer);
