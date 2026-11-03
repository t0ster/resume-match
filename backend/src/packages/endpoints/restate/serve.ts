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
import { JobCatalogRestateHandlers } from "#packages/job-catalog/restate.handlers";
import { JobProcessingRestateHandlers } from "#packages/job-processing/restate.handlers";
import { ProfileRestateHandlers } from "#packages/profile/restate.handlers";
import { ResumeReadyListener } from "#packages/profile/service";

// Each package's handler Layer registers its services with the endpoint; job fetching uses the
// fetch HTTP client. Restate streams both
// ways over HTTP/2 (experimental in Bun.serve); without disableLogger every invocation attempt
// would be logged. Closing the server ends invocation attempts before the database pool closes.
// shortcut: ResumeReady is only logged until job-search's handler exists (slice 3).
const resumeReadyListenerLayer = Layer.succeed(
  ResumeReadyListener,
  ResumeReadyListener.of({
    resumeReady: (event) => Effect.logInfo("Resume ready", event),
  }),
);

export const restateServerLayer = Layer.mergeAll(
  ProfileRestateHandlers.pipe(Layer.provide(resumeReadyListenerLayer)),
  JobCatalogRestateHandlers,
  JobProcessingRestateHandlers,
).pipe(
  Layer.provide([Restate.layerHttp, FetchHttpClient.layer]),
  (handlers) => HttpRouter.serve(handlers, { disableLogger: true }),
  Layer.provide(BunHttpServer.layer({ port: settings.restateEndpointPort, http2: true })),
);

/** Runs the endpoint until interrupted. */
export const restateServer = Layer.launch(restateServerLayer);
