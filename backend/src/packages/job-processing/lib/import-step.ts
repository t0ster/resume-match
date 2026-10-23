import * as restate from "@restatedev/restate-sdk";
import { Cause, Effect, Exit } from "effect";
import { z } from "zod";

import type { ImportJobError, MatchImportedJobError } from "./job-import";

type JobImportStepError = ImportJobError | MatchImportedJobError;

const jobImportFailureMessages = {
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
} as const satisfies Record<JobImportStepError["_tag"], string>;

const jobImportFailureMessageSchema = z.enum(Object.values(jobImportFailureMessages));

/** Retry decisions use typed failures, before Restate serializes them. */
function isRetryableImportFailure(failure: JobImportStepError): boolean {
  return (
    failure._tag === "ModelUnavailable" ||
    failure._tag === "ModelOutputInvalid" ||
    failure._tag === "StructuredJobEvidenceNotFound" ||
    failure._tag === "JobPageUnavailable" ||
    failure._tag === "JobStoreUnavailable"
  );
}

/** Marks a batch defect across journal replay without exposing its cause. */
export function jobImportBatchDefect(): restate.TerminalError {
  return new restate.TerminalError("Import stopped because of an internal error.", {
    metadata: { jobImportFailure: "defect" },
  });
}

/** Runtime suspension and cancellation are not ordinary import failures. */
export function isJobImportControlSignal(failure: unknown): boolean {
  return (
    restate.internal.isSuspendedError(failure) ||
    // Restate deserializes CancelledError as TerminalError; its reserved code survives.
    (failure instanceof restate.TerminalError && failure.code === 409)
  );
}

/**
 * Runs an import or match step with Restate-owned retries (three attempts, starting at 2s).
 * Only safe messages cross the journal boundary; defects stop the batch immediately.
 */
export function runJobImportStep<A>(
  ctx: restate.Context,
  name: string,
  operation: Effect.Effect<A, JobImportStepError>,
): restate.RestatePromise<A> {
  return ctx.run(
    name,
    async () => {
      const exit = await Effect.runPromiseExit(operation);
      if (Exit.isSuccess(exit)) return exit.value;
      if (exit.cause.reasons.some(Cause.isDieReason)) {
        ctx.console.error("Job import step defect", {
          step: name,
          cause: Cause.pretty(exit.cause),
        });
        throw jobImportBatchDefect();
      }
      const reason = exit.cause.reasons.find(Cause.isFailReason);
      if (!reason) throw new restate.CancelledError();

      const failure = reason.error;
      const retryable = isRetryableImportFailure(failure);
      const message = jobImportFailureMessages[failure._tag];
      ctx.console.warn("Job import step failed", {
        step: name,
        tag: failure._tag,
        retryable,
        ...("operation" in failure ? { operation: failure.operation } : {}),
        ...("code" in failure ? { code: failure.code } : {}),
        ...("status" in failure ? { status: failure.status } : {}),
        ...("statusCode" in failure ? { statusCode: failure.statusCode } : {}),
      });
      // SDK RetryableError bypasses ctx.run's configured retry intervals; plain Error uses them.
      if (retryable) throw new Error(message);
      throw new restate.TerminalError(message, {
        metadata: { jobImportFailure: failure._tag },
      });
    },
    { maxRetryAttempts: 3, initialRetryInterval: { seconds: 2 } },
  );
}

/**
 * Reads a safe item failure after replay or retry exhaustion; unexpected failures escape.
 * Restate retains the message but drops custom metadata when a retry budget is exhausted.
 */
export function jobImportFailureMessage(failure: unknown): string {
  if (
    !(failure instanceof restate.TerminalError) ||
    isJobImportControlSignal(failure) ||
    failure.metadata?.jobImportFailure === "defect"
  ) {
    throw failure;
  }
  const parsed = jobImportFailureMessageSchema.safeParse(failure.message);
  if (!parsed.success) throw failure;
  return parsed.data;
}
