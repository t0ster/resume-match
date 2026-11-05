/**
 * Implements postings' Restate contracts; {@link PostingsRestateHandlers} registers them with the
 * Restate endpoint. A defect fails the invocation at once, and its caller dies too.
 */
import { Restate } from "@t0ster/restate-effect";
import { Layer } from "effect";

import { findOrFetchStoredJob } from "./lib/job-fetching";
import { JobSources } from "./lib/sources/service";
import { PostingsStore } from "./lib/store";
import { type FindJobError, findJobError, JobFetching } from "./restate";
import { storedPostingSchema } from "./schema";

/**
 * Every handler: steps get three attempts, the first retry after two seconds, then a defect fails
 * the invocation at once, so callers die or get an error instead of waiting.
 */
const handlerOptions = {
  onDefect: "fail",
  runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
} as const;

/**
 * Whether another attempt may succeed, per find-job failure tag: temporary outages, and salary
 * extraction outputs a fresh model call may get right. Every
 * tag must be listed, so a new error cannot compile without a retry decision.
 */
const retryableFindJobErrors = {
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
  SalaryEvidenceNotFound: true,
} as const satisfies Record<FindJobError["_tag"], boolean>;

const jobFetchingHandlers = JobFetching.toLayer(
  {
    findOrFetchJob: (url) =>
      Restate.run("find-or-fetch-job", findOrFetchStoredJob(url), {
        success: storedPostingSchema,
        error: findJobError,
        retry: { while: (error: FindJobError) => retryableFindJobErrors[error._tag] },
      }),
  },
  handlerOptions,
);

/** Postings' Restate handlers, with their dependencies. */
export const PostingsRestateHandlers = jobFetchingHandlers.pipe(
  Layer.provide([PostingsStore.layer, JobSources.layer]),
);
