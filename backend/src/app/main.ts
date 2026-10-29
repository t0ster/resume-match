/**
 * Starts the HTTP API and, with SERVE_RESTATE=true, the Restate endpoint in the same process.
 * Settings load first, so an invalid environment exits before any server starts.
 */
import { Effect } from "effect";

import { settings } from "#lib/config";
import { apiServer } from "#packages/endpoints/api/handlers";
import { restateServer } from "#packages/endpoints/restate/serve";

import { runBackendServer } from "./lib/server-runtime";

if (settings.serveRestate && settings.apiPort === settings.restateEndpointPort) {
  throw new Error("API_PORT and RESTATE_ENDPOINT_PORT must differ when SERVE_RESTATE=true");
}

await runBackendServer(
  settings.serveRestate
    ? Effect.all([apiServer, restateServer], { concurrency: "unbounded" })
    : apiServer,
);
