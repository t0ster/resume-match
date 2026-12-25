/**
 * Restate endpoint: serves the Restate contracts on `RESTATE_ENDPOINT_PORT`. Run with
 * `SERVE_RESTATE=true bun run serve` (or `bun run restate:serve` for Restate only); register it
 * with the Restate CLI (`restate deployments register http://127.0.0.1:<RESTATE_ENDPOINT_PORT>`,
 * 9093 in `.env.example`).
 * See README "Recovery" before changing registrations.
 *
 * @packageDocumentation
 */
import { BunHttpServer } from "@effect/platform-bun";
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";

import { settings } from "#lib/config";
import { Semaphores } from "#lib/semaphore";
import { JobListRestate } from "#packages/job-list/restate";
import { JobListRestateHandlers } from "#packages/job-list/restate.handlers";
import { JobList } from "#packages/job-list/service";
import { PipelineRestate } from "#packages/pipeline/restate";
import { gatewaySemaphore, PipelineRestateHandlers } from "#packages/pipeline/restate.handlers";
import {
  JobAnalysisChangedListener,
  JobExclusions,
  JobImportedListener,
  MatchChangedListener,
} from "#packages/pipeline/service";
import { PostingsRestateHandlers, siteSemaphores } from "#packages/postings/restate.handlers";
import { ProfileRestateHandlers } from "#packages/profile/restate.handlers";
import {
  GlobalMatchingEnabledListener,
  ResumeVersionAddedListener,
} from "#packages/profile/service";
import { ResumeExportRestateHandlers } from "#packages/resume-export/restate.handlers";

// Restate streams both ways over HTTP/2 (experimental in Bun.serve); without disableLogger every
// invocation attempt would be logged. Closing the server ends invocation attempts before the
// database pool closes.
const resumeAnalysis = Restate.client(PipelineRestate.ResumeAnalysis);
const jobListSync = Restate.client(JobListRestate.JobListSync);
const matchingTriggers = Restate.client(PipelineRestate.MatchingTriggers);

const globalMatchingEnabledListenerLayer = Layer.succeed(
  GlobalMatchingEnabledListener,
  GlobalMatchingEnabledListener.of({
    globalMatchingEnabled: ({ resumeVersionId }) =>
      matchingTriggers
        .classifyResumeVersion({ resumeVersionId, afterJobId: null }, { discard: true })
        .pipe(Effect.asVoid, Effect.orDie),
  }),
);

// Producers call these inside their invocations, so the sends are journaled there.
const resumeVersionAddedListenerLayer = Layer.succeed(
  ResumeVersionAddedListener,
  ResumeVersionAddedListener.of({
    resumeVersionAdded: (event) =>
      resumeAnalysis
        .key(event.resumeVersionId)
        .onResumeVersionAdded(event, { discard: true })
        .pipe(Effect.asVoid, Effect.orDie),
  }),
);

const pipelineListenersLayer = Layer.mergeAll(
  Layer.succeed(
    JobImportedListener,
    JobImportedListener.of({
      jobImported: (event) =>
        jobListSync.onJobImported(event, { discard: true }).pipe(Effect.asVoid, Effect.orDie),
    }),
  ),
  Layer.succeed(
    JobAnalysisChangedListener,
    JobAnalysisChangedListener.of({
      jobAnalysisChanged: (event) =>
        jobListSync
          .onJobAnalysisChanged(event, { discard: true })
          .pipe(Effect.asVoid, Effect.orDie),
    }),
  ),
  Layer.succeed(
    MatchChangedListener,
    MatchChangedListener.of({
      matchChanged: (event) =>
        jobListSync.onMatchChanged(event, { discard: true }).pipe(Effect.asVoid, Effect.orDie),
    }),
  ),
);

// Pipeline's matching skips what the job list excludes (deleted, trashed or archived jobs).
const jobExclusionsLayer = Layer.effect(
  JobExclusions,
  Effect.map(JobList.Service, (jobList) =>
    JobExclusions.of({
      excludedJobIds: jobList.excludedJobIds,
      excludedProfileIds: jobList.excludedProfileIds,
    }),
  ),
).pipe(Layer.provide(JobList.layer));

export const restateServerLayer = Layer.mergeAll(
  ProfileRestateHandlers.pipe(
    Layer.provide([resumeVersionAddedListenerLayer, globalMatchingEnabledListenerLayer]),
  ),
  PostingsRestateHandlers,
  PipelineRestateHandlers.pipe(Layer.provide([pipelineListenersLayer, jobExclusionsLayer])),
  JobListRestateHandlers,
  ResumeExportRestateHandlers,
).pipe(
  Layer.provideMerge(Semaphores.layer(gatewaySemaphore, ...Object.values(siteSemaphores))),
  Layer.provide([Restate.layerHttp, FetchHttpClient.layer]),
  (handlers) => HttpRouter.serve(handlers, { disableLogger: true }),
  Layer.provide(BunHttpServer.layer({ port: settings.restateEndpointPort, http2: true })),
);

/** Runs the endpoint until interrupted. */
export const restateServer = Layer.launch(restateServerLayer);
