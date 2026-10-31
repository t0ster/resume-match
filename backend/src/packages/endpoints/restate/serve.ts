/**
 * Restate endpoint: serves the Restate contracts on `RESTATE_ENDPOINT_PORT`. Run with
 * `SERVE_RESTATE=true bun run serve` (or `bun run restate:serve` for Restate only); register it
 * with the Restate CLI (`restate deployments register --force http://127.0.0.1:9093`), again
 * after adding, removing or renaming services or handlers.
 *
 * @packageDocumentation
 */
import { Restate } from "@bravetoaster/restate-effect";
import { Layer } from "effect";

import { settings } from "#lib/config";
import { Profile } from "#packages/profile";
import { ResumeCreation, ResumeProcessing } from "#packages/profile/restate";

// Closing the endpoint ends invocation attempts before the database pool closes.
export const restateServerLayer = Restate.layerServer([ResumeCreation, ResumeProcessing], {
  port: settings.restateEndpointPort,
}).pipe(Layer.provide([Profile.resumeCreationLayer, Profile.resumeProcessingLayer]));

/** Runs the endpoint until interrupted. */
export const restateServer = Layer.launch(restateServerLayer);
