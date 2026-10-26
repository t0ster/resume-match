import { Cause, Effect, Exit, type Scope } from "effect";

import { closeLegacyDatabase, EffectDatabase, effectDatabaseLayer } from "#packages/db";

/** Own server scopes and both database pools through startup failure and SIGINT/SIGTERM. */
export async function runBackendServer(
  server: Effect.Effect<unknown, unknown, Scope.Scope | EffectDatabase>,
): Promise<void> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const exit = await Effect.runPromiseExit(
      Effect.scoped(server).pipe(
        Effect.provide(effectDatabaseLayer),
        Effect.ensuring(Effect.promise(closeLegacyDatabase)),
      ),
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
