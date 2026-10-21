/**
 * Restate endpoint: serves every Restate service on `RESTATE_ENDPOINT_PORT`. Run with
 * `bun run restate:serve`; register it with the local Restate server once with
 * `bun run restate:register`, and again after adding or changing services or handlers.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import { crawler } from "#packages/crawler";
import { createEventBus } from "#packages/eventbus";
import {
  jobMatching,
  jobProcessing,
  jobProcessingEventSubscriptions,
} from "#packages/job-processing";
import { candidateProcessing, profileService } from "#packages/profile";

const port = Number(process.env.RESTATE_ENDPOINT_PORT);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error("RESTATE_ENDPOINT_PORT must be an integer between 1 and 65535");
}

/** Delivers domain events to the subscriptions exported by subscriber packages. */
const eventBus = createEventBus([jobProcessingEventSubscriptions]);

await restate.serve({
  services: [profileService, candidateProcessing, jobProcessing, jobMatching, crawler, eventBus],
  port,
});
