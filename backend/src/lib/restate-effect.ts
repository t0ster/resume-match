import * as restate from "@restatedev/restate-sdk";
import { Cause, Effect, Exit } from "effect";

/**
 * Journals an Effect with ctx.run; callers translate failures to Error (retry) or TerminalError (stop).
 * Native Restate options control retries and serialization; no retry defaults are imposed here.
 * Attempt completion interrupts execution. Defects/local interruption terminate with effectDefect
 * metadata so callers can distinguish them from expected failures after journal replay.
 * Multiple typed failures use the first Cause reason; defects and interruption take precedence.
 */
export function runRestateEffect<A>(
  ctx: restate.Context,
  name: string,
  operation: Effect.Effect<A, Error>,
  options: restate.RunOptions<A> = {},
): restate.RestatePromise<A> {
  return ctx.run(
    name,
    async () => {
      const signal = ctx.request().attemptCompletedSignal;
      if (signal.aborted) throw new Error("Restate attempt ended before Effect execution");
      const exit = await Effect.runPromiseExit(operation, { signal });
      if (signal.aborted) throw new Error("Restate attempt ended during Effect execution");
      if (Exit.isSuccess(exit)) return exit.value;
      const failed = exit.cause.reasons.find(Cause.isFailReason);
      if (
        failed &&
        !exit.cause.reasons.some(Cause.isDieReason) &&
        !exit.cause.reasons.some(Cause.isInterruptReason)
      ) {
        throw failed.error;
      }
      ctx.console.error("Restate Effect stopped", {
        invocationId: ctx.request().id,
        reasons: exit.cause.reasons.map((reason) => reason._tag),
      });
      throw new restate.TerminalError("Effect stopped because of an internal error.", {
        metadata: { effectDefect: "true" },
      });
    },
    options,
  );
}
