import { Cause, Effect, Exit, Layer, type Scope } from "effect";

import { EffectDatabase } from "#packages/db/effect-database";
import { HandjobStore } from "#packages/handjob";
import { JobProcessingStore } from "#packages/job-processing";
import { ProfileStore } from "#packages/profile";

const applicationStores = Layer.mergeAll(
  HandjobStore.layer,
  JobProcessingStore.layer,
  ProfileStore.layer,
).pipe(Layer.provide(EffectDatabase.layer));

/** Own server scopes and the native database pool through startup failure and SIGINT/SIGTERM. */
export async function runBackendServer(
  server: Effect.Effect<
    unknown,
    unknown,
    Scope.Scope | HandjobStore.Service | JobProcessingStore.Service | ProfileStore.Service
  >,
): Promise<void> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const exit = await Effect.runPromiseExit(
      Effect.scoped(server).pipe(Effect.provide(applicationStores)),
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
