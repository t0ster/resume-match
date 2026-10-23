import type * as restate from "@restatedev/restate-sdk";
import type { Effect } from "effect";

import { type EffectStepResult, runEffectStep } from "#lib/restate-effect";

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

/**
 * Runs an import or match step with Restate-owned retries (three attempts, starting at 2s).
 * Only safe messages cross the journal boundary; defects stop the batch immediately.
 */
export function runJobImportStep<A>(
  ctx: restate.Context,
  name: string,
  operation: Effect.Effect<A, JobImportStepError>,
): restate.RestatePromise<EffectStepResult<A>> {
  return runEffectStep(ctx, name, operation, (failure) => ({
    tag: failure._tag,
    retryable: isRetryableImportFailure(failure),
    message: jobImportFailureMessages[failure._tag],
    diagnostics: {
      ...("operation" in failure ? { operation: failure.operation } : {}),
      ...("code" in failure ? { code: failure.code } : {}),
      ...("status" in failure ? { status: failure.status } : {}),
      ...("statusCode" in failure ? { statusCode: failure.statusCode } : {}),
    },
  }));
}
