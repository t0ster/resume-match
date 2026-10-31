/** One durable import step with the import pipeline's retry decisions. */
import { Restate } from "@t0ster/restate-effect";
import type { Effect, Schema } from "effect";

import type { ImportStepError } from "../restate";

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
} as const satisfies Record<ImportStepError["_tag"], boolean>;

type Codec = Schema.ConstraintCodec<any, any, never, never>;

/**
 * Runs one import step as a journaled `Restate.run` that also retries the retryable declared
 * failures above. Attempts and backoff come from the handler layer's `runRetry`; the last
 * retryable failure is returned, and a defect dies once attempts are exhausted.
 */
export const importStep = <A extends Codec, E extends Codec, R>(
  name: string,
  operation: Effect.Effect<A["Type"], E["Type"], R>,
  options: { readonly success: A; readonly error: E },
) =>
  Restate.run(name, operation as never, {
    ...options,
    retry: { while: (error: ImportStepError) => retryableJobProcessingFailures[error._tag] },
  }) as Restate.Durable<A["Type"], E["Type"], R | Restate.Invocation>;
