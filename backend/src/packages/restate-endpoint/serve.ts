/**
 * Restate endpoint: serves every Restate service on `RESTATE_ENDPOINT_PORT`. Run with
 * `bun run restate:serve`; register it with the Restate CLI
 * (`restate deployments register --force http://127.0.0.1:9093`), again after adding, removing or
 * renaming services or handlers.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import { profileService, resumeProcessing } from "#packages/profile";

const port = Number(process.env.RESTATE_ENDPOINT_PORT);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error("RESTATE_ENDPOINT_PORT must be an integer between 1 and 65535");
}

await restate.serve({
  services: [profileService, resumeProcessing],
  port,
});
