/**
 * Restate endpoint: serves every Restate service on `RESTATE_ENDPOINT_PORT`. Run with
 * `SERVE_RESTATE=true bun run serve` (or `bun run restate:serve` for Restate only); register it with the Restate CLI
 * (`restate deployments register --force http://127.0.0.1:9093`), again after adding, removing or
 * renaming services or handlers.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import { settings } from "#lib/settings";
import {
  jobFetching,
  jobImportBatch,
  jobImports,
  jobMatching,
  jobPreparation,
} from "#packages/job-processing";
import { userJobMatching } from "#packages/job-processing/user-job-matching";
import { profileService, resumeProcessing } from "#packages/profile";

await restate.serve({
  services: [
    profileService,
    resumeProcessing,
    jobImports.definition,
    jobImportBatch.definition,
    jobFetching.definition,
    jobPreparation.definition,
    jobMatching.definition,
    userJobMatching.definition,
  ],
  port: settings.restateEndpointPort,
});
