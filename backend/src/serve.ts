/**
 * Starts the HTTP API and, with SERVE_RESTATE=true, the Restate endpoint in the same process.
 * Settings load first, so an invalid environment exits before any server starts.
 */
import { settings } from "#lib/settings";

if (settings.serveRestate) {
  if (settings.apiPort === settings.restateEndpointPort) {
    throw new Error("API_PORT and RESTATE_ENDPOINT_PORT must differ when SERVE_RESTATE=true");
  }
  await import("#packages/restate-endpoint/serve");
}

await import("#packages/api/serve");
