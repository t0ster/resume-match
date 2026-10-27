import { Cause, Effect, Exit, Layer, type Scope } from "effect";

import { effectDatabaseLayer } from "#packages/db/effect-database";
import { HandjobStore, handjobStoreLayer } from "#packages/handjob";
import { JobProcessingStore, jobProcessingStoreLayer } from "#packages/job-processing";
import { ProfileStore, profileStoreLayer } from "#packages/profile";

const applicationStores = Layer.mergeAll(
  handjobStoreLayer,
  jobProcessingStoreLayer,
  profileStoreLayer,
).pipe(Layer.provide(effectDatabaseLayer));

/** Own server scopes and the native database pool through startup failure and SIGINT/SIGTERM. */
export async function runBackendServer(
  server: Effect.Effect<
    unknown,
    unknown,
    Scope.Scope | HandjobStore | JobProcessingStore | ProfileStore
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
