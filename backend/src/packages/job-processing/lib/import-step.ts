import type * as restate from "@restatedev/restate-sdk";
import type { Effect } from "effect";

import { type FailureSchema, type RestateCall, runStep } from "#lib/restate-effect";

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
  JobStoreUnavailable: true,
  JobStoreFailed: false,
  ModelUnavailable: true,
  ModelRequestRejected: false,
  ModelRefused: false,
  ModelOutputInvalid: true,
  StructuredJobEvidenceNotFound: true,
} as const satisfies Record<ImportStepError["_tag"], boolean>;

/**
 * Runs one import step with {@link runStep}: three attempts in total, the first retry after two
 * seconds, for retryable failures. `yield*` it for its value or declared failure (after the last
 * attempt if retryable). Each step
 * handler runs only this, so its retries never end another step's attempt.
 */
export function runImportStep<A, E extends ImportStepError>(
  ctx: restate.Context,
  name: string,
  operation: Effect.Effect<A, E>,
  failure: FailureSchema<E>,
): RestateCall<A, E> {
  return runStep(ctx, name, operation, {
    failure,
    isRetryable: (error) => retryableJobProcessingFailures[error._tag],
    maxRetryAttempts: 3,
    initialRetryInterval: { seconds: 2 },
  });
}
