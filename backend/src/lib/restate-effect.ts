import * as restate from "@restatedev/restate-sdk";
import { Cause, Effect, Exit } from "effect";
import { z } from "zod";

const stepFailureSchema = z.object({
  protocol: z.literal("effect-step-failure/v1"),
  tag: z.string(),
  message: z.string(),
});

/** Only policy-approved fields may cross the durable journal boundary. */
export type EffectStepPolicy<E> = (error: E) => {
  tag: string;
  message: string;
  retryable: boolean;
  diagnostics?: Record<string, string | number | boolean | undefined>;
};

/** Expected failures are values; defects and runtime control signals escape. */
export type EffectStepResult<A> =
  | { kind: "success"; value: A }
  | { kind: "failure"; tag: string; message: string };

/** Control signals must never be decoded as a journaled step failure. */
function isRestateControlSignal(failure: unknown): boolean {
  return (
    restate.internal.isSuspendedError(failure) ||
    (failure instanceof restate.TerminalError && failure.code === 409)
  );
}

/** Fixed categories only: custom names, messages, stacks and payloads are not safe diagnostics. */
function restateFailureKind(failure: unknown): string {
  if (failure instanceof restate.TerminalError) {
    return failure.code === 409 ? "cancelled" : "terminal";
  }
  if (failure instanceof TypeError) return "type-error";
  if (failure instanceof ReferenceError) return "reference-error";
  if (failure instanceof RangeError) return "range-error";
  if (failure instanceof SyntaxError) return "syntax-error";
  return failure instanceof Error ? "error" : "non-error";
}

/**
 * Skips completed/suspended attempts; cancellation persists failure state before being rethrown.
 * A failing onFailure callback escapes unchanged so Restate can retry or suspend persistence.
 */
export function createRestateHandler<I, A>(
  options: restate.ServiceHandlerOpts<I, A> & {
    /** Must be replay-safe and complete before the invocation can terminate. */
    onFailure: (ctx: restate.Context, input: I) => Promise<void>;
    /** Safe terminal message; never the raw exception text. */
    failureMessage: string;
    diagnostics?: (input: I) => Record<string, string | number | boolean>;
  },
  operation: (ctx: restate.Context, input: I) => Promise<A>,
): restate.RemoveVoidArgument<(ctx: restate.Context, input: I) => Promise<A>> {
  const { onFailure, failureMessage, diagnostics, ...handlerOptions } = options;
  return restate.handlers.handler(handlerOptions, async (ctx, input) => {
    try {
      return await operation(ctx, input);
    } catch (failure) {
      if (
        ctx.request().attemptCompletedSignal.aborted ||
        restate.internal.isSuspendedError(failure)
      ) {
        throw failure;
      }
      ctx.console.error("Restate handler stopped", {
        ...diagnostics?.(input),
        invocationId: ctx.request().id,
        failureKind: restateFailureKind(failure),
      });
      await onFailure(ctx, input);
      if (failure instanceof restate.TerminalError && failure.code === 409) throw failure;
      throw new restate.TerminalError(failureMessage);
    }
  });
}

/**
 * Executes an Effect with Restate-owned retries: three attempts, starting at two seconds.
 * Callers must make repeated execution safe. Policy controls classification and safe diagnostics.
 * Defects take precedence over interruption, then typed failures. For multiple typed failures,
 * the first reason in Effect's Cause determines the reported failure and retry policy.
 */
export function runEffectStep<A, E>(
  ctx: restate.Context,
  name: string,
  operation: Effect.Effect<A, E>,
  policy: EffectStepPolicy<E>,
): restate.RestatePromise<EffectStepResult<A>> {
  return ctx
    .run(
      name,
      async (): Promise<EffectStepResult<A>> => {
        const signal = ctx.request().attemptCompletedSignal;
        const exit = await Effect.runPromiseExit(operation, { signal });
        // The attempt has no authority to report a result or persist failure state after completion.
        if (signal.aborted) throw new Error("Restate attempt ended during Effect execution");
        if (Exit.isSuccess(exit)) return { kind: "success", value: exit.value };
        if (exit.cause.reasons.some(Cause.isDieReason)) {
          ctx.console.error("Effect step defect", {
            step: name,
            invocationId: ctx.request().id,
            defectKinds: exit.cause.reasons
              .filter(Cause.isDieReason)
              .map((reason) => restateFailureKind(reason.defect)),
          });
          throw new restate.TerminalError("Effect step stopped because of an internal error.");
        }
        if (exit.cause.reasons.some(Cause.isInterruptReason)) {
          ctx.console.error("Effect step interrupted locally", {
            step: name,
            invocationId: ctx.request().id,
          });
          throw new restate.TerminalError("Effect step interrupted locally.");
        }
        const reason = exit.cause.reasons.find(Cause.isFailReason);
        if (!reason)
          throw new restate.TerminalError("Effect step failed without a failure reason.");

        const { tag, message, retryable, diagnostics } = policy(reason.error);
        ctx.console.warn("Effect step failed", {
          ...diagnostics,
          step: name,
          tag,
          retryable,
          failureCount: exit.cause.reasons.filter(Cause.isFailReason).length,
        });
        if (!retryable) return { kind: "failure", tag, message };
        // Restate drops metadata on retry exhaustion, but retains the error message.
        // Encode a protocol envelope, never infer a failure category from user-facing text.
        throw new Error(JSON.stringify({ protocol: "effect-step-failure/v1", tag, message }));
      },
      { maxRetryAttempts: 3, initialRetryInterval: { seconds: 2 } },
    )
    .map((result, failure): EffectStepResult<A> => {
      if (failure === undefined) {
        if (result === undefined) throw new Error("Effect step returned no result");
        return result;
      }
      if (!(failure instanceof restate.TerminalError) || isRestateControlSignal(failure)) {
        throw failure;
      }
      let envelope: unknown;
      try {
        envelope = JSON.parse(failure.message);
      } catch {
        throw failure;
      }
      const parsed = stepFailureSchema.safeParse(envelope);
      if (!parsed.success) throw failure;
      return { kind: "failure", tag: parsed.data.tag, message: parsed.data.message };
    });
}
