import * as restate from "@restatedev/restate-sdk";
import { Effect } from "effect";

import { runRestateEffect } from "#lib/restate-effect";

import type { ComputeResultError, FindJobError, StructureJobError } from "./job-import";

/** Expected failures of any import step. */
export type ImportStepError = FindJobError | StructureJobError | ComputeResultError;

/** Safe progress messages by failure tag; provider and database details are never shown. */
const importStepFailureMessages = {
  UnsupportedJobSite: "Unsupported job site",
  NotAJobPageUrl: "Not a job page URL",
  JobPageNotFound: "Job page not found",
  JobPageUnavailable: "Job page could not be fetched",
  JobPageRequestRejected: "Job page request was rejected",
  JobPageUnreadable: "Job page could not be read",
  JobConversionFailed: "Job posting could not be converted",
  JobStoreFailed: "Job results could not be stored or loaded",
  JobStoreUnavailable: "Job results could not be stored or loaded",
  ModelUnavailable: "Model service is unavailable",
  ModelRequestRejected: "Model request was rejected",
  ModelRefused: "Model declined to process this content",
  ModelOutputInvalid: "Model returned an unusable result",
  StructuredJobEvidenceNotFound: "Extracted job evidence could not be verified",
} as const satisfies Record<ImportStepError["_tag"], string>;

/** Retry decisions use typed failures, before Restate serializes them. */
function isRetryableImportFailure(failure: ImportStepError): boolean {
  return (
    failure._tag === "ModelUnavailable" ||
    failure._tag === "ModelOutputInvalid" ||
    failure._tag === "StructuredJobEvidenceNotFound" ||
    failure._tag === "JobPageUnavailable" ||
    failure._tag === "JobStoreUnavailable"
  );
}

/** Every import step: three attempts in total, the first retry after two seconds. */
const importStepRetry = { maxRetryAttempts: 3, initialRetryInterval: { seconds: 2 } };

/**
 * Runs one import step as a journaled `ctx.run` with {@link importStepRetry}. Expected failures
 * become retryable errors or TerminalErrors with a safe message; after the last attempt Restate
 * throws a TerminalError with that message. Defects terminate with `effectDefect` metadata.
 * Each step handler runs only this, so its retries never end another step's attempt.
 */
export function runImportStep<A>(
  ctx: restate.Context,
  name: string,
  operation: Effect.Effect<A, ImportStepError>,
): restate.RestatePromise<A> {
  const importFailure = (failure: ImportStepError): Error => {
    const retryable = isRetryableImportFailure(failure);
    ctx.console.warn("Job import step failed", {
      step: name,
      tag: failure._tag,
      retryable,
      ...("operation" in failure ? { operation: failure.operation } : {}),
      ...("code" in failure ? { code: failure.code } : {}),
      ...("status" in failure ? { status: failure.status } : {}),
      ...("statusCode" in failure ? { statusCode: failure.statusCode } : {}),
    });
    const message = importStepFailureMessages[failure._tag];
    return retryable ? new Error(message) : new restate.TerminalError(message);
  };
  return runRestateEffect(
    ctx,
    name,
    operation.pipe(Effect.mapError(importFailure)),
    importStepRetry,
  );
}

/**
 * Whether a failed step call is an expected failure: terminal, or retries exhausted. Defects
 * (`effectDefect` metadata) and cancellation (409) stop the batch instead.
 */
export function isExpectedStepFailure(failure: unknown): failure is restate.TerminalError {
  return (
    failure instanceof restate.TerminalError &&
    failure.code !== 409 &&
    failure.metadata?.effectDefect !== "true"
  );
}
