/**
 * Restate endpoint: serves the Restate contracts on `RESTATE_ENDPOINT_PORT`. Run with
 * `SERVE_RESTATE=true bun run serve` (or `bun run restate:serve` for Restate only); register it
 * with the Restate CLI (`restate deployments register --force http://127.0.0.1:9093`), again
 * after adding, removing or renaming services or handlers.
 *
 * @packageDocumentation
 */
import { BunHttpServer } from "@effect/platform-bun";
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";

import { settings } from "#lib/config";
import { JobAnalysisRestate } from "#packages/job-analysis/restate";
import { JobAnalysisRestateHandlers } from "#packages/job-analysis/restate.handlers";
import { JobAnalysisChangedListener } from "#packages/job-analysis/service";
import { JobCatalogRestateHandlers } from "#packages/job-catalog/restate.handlers";
import { JobChangedListener } from "#packages/job-catalog/service";
import { JobSearchRestate } from "#packages/job-search/restate";
import { JobSearchRestateHandlers } from "#packages/job-search/restate.handlers";
import { ProfileRestateHandlers } from "#packages/profile/restate.handlers";
import { ResumeReadyListener } from "#packages/profile/service";

// Each package's handler Layer registers its services with the endpoint; job fetching uses the
// fetch HTTP client. Restate streams both
// ways over HTTP/2 (experimental in Bun.serve); without disableLogger every invocation attempt
// would be logged. Closing the server ends invocation attempts before the database pool closes.
const resumeReadyMatching = Restate.client(JobSearchRestate.ResumeReadyMatching);
const jobListSync = Restate.client(JobSearchRestate.JobListSync);
const jobAnalysis = Restate.client(JobAnalysisRestate.JobAnalysis);

// Profile's ResumeProcessing calls this inside its invocation, so the send is journaled there.
const resumeReadyListenerLayer = Layer.succeed(
  ResumeReadyListener,
  ResumeReadyListener.of({
    resumeReady: (event) =>
      resumeReadyMatching.onResumeReady(event, { discard: true }).pipe(Effect.asVoid, Effect.orDie),
  }),
);

// Job-catalog's handlers call this inside their invocations, so the sends are journaled there.
const jobChangedListenerLayer = Layer.succeed(
  JobChangedListener,
  JobChangedListener.of({
    jobChanged: (event) =>
      Effect.all(
        [
          jobListSync.onJobChanged(event, { discard: true }),
          jobAnalysis.key(event.jobId).onJobChanged(event, { discard: true }),
        ],
        { discard: true },
      ).pipe(Effect.orDie),
  }),
);

// Job-analysis's handlers call this inside their invocations, so the send is journaled there.
const jobAnalysisChangedListenerLayer = Layer.succeed(
  JobAnalysisChangedListener,
  JobAnalysisChangedListener.of({
    jobAnalysisChanged: (event) =>
      jobListSync.onJobAnalysisChanged(event, { discard: true }).pipe(Effect.asVoid, Effect.orDie),
  }),
);

export const restateServerLayer = Layer.mergeAll(
  ProfileRestateHandlers.pipe(Layer.provide(resumeReadyListenerLayer)),
  JobCatalogRestateHandlers.pipe(Layer.provide(jobChangedListenerLayer)),
  JobAnalysisRestateHandlers.pipe(Layer.provide(jobAnalysisChangedListenerLayer)),
  JobSearchRestateHandlers,
).pipe(
  Layer.provide([Restate.layerHttp, FetchHttpClient.layer]),
  (handlers) => HttpRouter.serve(handlers, { disableLogger: true }),
  Layer.provide(BunHttpServer.layer({ port: settings.restateEndpointPort, http2: true })),
);

/** Runs the endpoint until interrupted. */
export const restateServer = Layer.launch(restateServerLayer);
