import type * as restate from "@restatedev/restate-sdk";
import { type Context, Effect } from "effect";

import { type FailureSchema, type RestateCall, runStep } from "#lib/restate-effect";
import { isRetryableDatabaseError } from "#packages/db/effect-database";

import type { ImportStepError } from "./errors";

/**
 * Whether another attempt may succeed, per job processing failure tag: temporary outages, and
 * model outputs a fresh attempt may get right. Every tag must be listed, so a new error cannot
 * compile without a retry decision.
 */
const retryableJobProcessingFailures = {
  UnsupportedJobSite: false,
  NotAJobPageUrl: false,
  JobPageNotFound: false,
  JobPageUnavailable: true,
  JobPageRequestRejected: false,
  JobPageUnreadable: false,
  JobConversionFailed: false,
  ModelUnavailable: true,
  ModelRequestRejected: false,
  ModelRefused: false,
  ModelOutputInvalid: true,
  StructuredJobEvidenceNotFound: true,
} as const satisfies Record<
  Exclude<ImportStepError["_tag"], "SqlError" | "EffectDrizzleQueryError">,
  boolean
>;

/**
 * Runs one import step with {@link runStep}: three attempts in total, the first retry after two
 * seconds, for retryable failures. `yield*` it for its value or declared failure (after the last
 * attempt if retryable). Each step
 * handler runs only this, so its retries never end another step's attempt.
 */
export function runImportStep<A, E extends ImportStepError, R>(
  ctx: restate.Context,
  name: string,
  operation: Effect.Effect<A, E, R>,
  failure: FailureSchema<E>,
  services: Context.Context<R>,
): RestateCall<A, E> {
  return runStep(ctx, name, operation.pipe(Effect.provideContext(services)), {
    failure,
    isRetryable: (error) =>
      error._tag === "SqlError" || error._tag === "EffectDrizzleQueryError"
        ? isRetryableDatabaseError(error)
        : retryableJobProcessingFailures[error._tag],
    maxRetryAttempts: 3,
    initialRetryInterval: { seconds: 2 },
  });
}
