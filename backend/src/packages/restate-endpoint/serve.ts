/**
 * Restate endpoint: serves every Restate service on `RESTATE_ENDPOINT_PORT`. Run with
 * `SERVE_RESTATE=true bun run serve` (or `bun run restate:serve` for Restate only); register it with the Restate CLI
 * (`restate deployments register --force http://127.0.0.1:9093`), again after adding, removing or
 * renaming services or handlers.
 *
 * @packageDocumentation
 */
import { createServer } from "node:http2";

import * as restate from "@restatedev/restate-sdk";
import { Effect } from "effect";

import { settings } from "#lib/settings";
import {
  jobFetching,
  jobImportBatch,
  jobImports,
  jobMatching,
  jobPreparation,
  jobUrlPreparation,
  userJobMatching,
} from "#packages/job-processing";
import { profileService, resumeProcessing } from "#packages/profile";

/** Scoped HTTP/2 endpoint; closing sessions ends attempts before database pools close. */
export const restateServer = Effect.gen(function* () {
  const server = yield* Effect.acquireRelease(
    Effect.sync(() => {
      const server = createServer(
        restate.createEndpointHandler({
          services: [
            profileService.definition,
            resumeProcessing,
            jobImports.definition,
            jobImportBatch.definition,
            jobFetching.definition,
            jobPreparation.definition,
            jobUrlPreparation.definition,
            jobMatching.definition,
            userJobMatching.definition,
          ],
        }),
      );
      const sessions = new Set<import("node:http2").ServerHttp2Session>();
      server.on("session", (session) => {
        sessions.add(session);
        session.once("close", () => sessions.delete(session));
      });
      return { server, sessions };
    }),
    ({ server, sessions }) =>
      Effect.promise(
        () =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
            for (const session of sessions) session.destroy();
          }),
      ),
  );
  yield* Effect.callback<void, Error>((resume) => {
    const onError = () => resume(Effect.fail(new Error("Restate endpoint failed to listen")));
    server.server.once("error", onError);
    server.server.listen(settings.restateEndpointPort, () => resume(Effect.void));
    return Effect.sync(() => server.server.removeListener("error", onError));
  });
  return yield* Effect.never;
});
