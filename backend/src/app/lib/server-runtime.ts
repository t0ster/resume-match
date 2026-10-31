import { Restate } from "@bravetoaster/restate-effect";
import { Cause, Effect, Exit, Layer, type Scope } from "effect";

import { settings } from "#lib/config";
import { EffectDatabase } from "#packages/db/effect-database";
import { HandjobStore } from "#packages/handjob";
import { JobProcessingStore } from "#packages/job-processing";

// shortcut: handjob and job-processing stores are provided here until those packages' layers
// provide their own, as profile's do.
const processResources = Layer.mergeAll(
  HandjobStore.layer,
  JobProcessingStore.layer,
  Restate.layerIngress({ url: settings.restateIngressUrl.href }),
).pipe(Layer.provideMerge(EffectDatabase.layer));

/** Own server scopes and the native database pool through startup failure and SIGINT/SIGTERM. */
export async function runBackendServer(
  server: Effect.Effect<
    unknown,
    unknown,
    | Scope.Scope
    | EffectDatabase.Service
    | Restate.Transport
    | HandjobStore.Service
    | JobProcessingStore.Service
  >,
): Promise<void> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const exit = await Effect.runPromiseExit(
      Effect.scoped(server).pipe(Effect.provide(processResources)),
      { signal: controller.signal },
    );
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      console.error("Backend server stopped because of an internal error");
      process.exitCode = 1;
    }
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}
