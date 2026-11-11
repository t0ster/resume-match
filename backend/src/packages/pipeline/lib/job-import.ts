/**
 * One URL import batch, end to end: fetches each pending URL's job through postings' `JobFetching`
 * concurrently, records each found job's import once (however many URLs lead to it), and
 * reports progress with safe error messages; `JobImportBatch.run` runs it.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Result } from "effect";

import {
  type FindJobError,
  JobFetching,
  type SearchJobUrlsError,
} from "#packages/postings/restate";
import type { StoredPosting } from "#packages/postings/schema";
import type { JobId } from "#packages/structured-job/schema";

import type { ImportBatch } from "../schema";

const jobFetching = Restate.client(JobFetching);

/** Safe progress messages by failure tag; error contents are never shown. */
const importFailureMessages = {
  UnsupportedJobSite: "Unsupported job site",
  NotAJobPageUrl: "Not a job page URL",
  JobPageNotFound: "Job page not found",
  JobPageUnavailable: "Job page could not be fetched",
  JobPageRequestRejected: "Job page request was rejected",
  JobPageUnreadable: "Job page could not be read",
  JobConversionFailed: "Job posting could not be converted",
  ModelUnavailable: "Model service is unavailable",
  ModelRateLimited: "Model service is busy",
  ModelRequestRejected: "Model request was rejected",
  ModelRefused: "Model declined to process this content",
  ModelOutputInvalid: "Model returned an unusable result",
  SalaryEvidenceNotFound: "Extracted salary could not be verified",
} as const satisfies Record<FindJobError["_tag"], string>;

/**
 * Safe messages for a search that cannot be read, by failure tag. `UnsupportedJobSite` and
 * `NotASearchUrl` do not occur: only `Postings.isSearchUrl` URLs are read.
 */
export const searchFailureMessages = {
  UnsupportedJobSite: "Unsupported job site",
  NotASearchUrl: "Not a search URL",
  SearchFoundNoJobs: "Search found no jobs",
  JobPageNotFound: "Search page not found",
  JobPageUnavailable: "Search page could not be fetched",
  JobPageRequestRejected: "Search page request was rejected",
  JobPageUnreadable: "Search page could not be read",
} as const satisfies Record<SearchJobUrlsError["_tag"], string>;

/** Settled URLs between progress saves. */
const progressChunk = 25;

/** A settled URL's outcome, without its URL: imported, or failed with a safe message. */
type Settled = { status: "imported"; jobId: JobId } | { status: "failed"; error: string };

/** A batch with no pending URL is complete. */
export const isBatchComplete = (batch: ImportBatch) =>
  batch.urls.every(({ status }) => status !== "pending");

/** The durable operations an import needs from its runner; both are journaled by the caller. */
export interface ImportIo<R> {
  /** Records a found posting's import for the user (and publishes it, starts its analysis and matching). */
  readonly saveJob: (stored: StoredPosting) => Effect.Effect<void, never, R>;
  /** Publishes the batch's progress: every 25 settled URLs and at completion. */
  readonly saveProgress: (progress: ImportBatch) => Effect.Effect<void, never, R>;
}

/**
 * Imports a just-submitted batch's pending URLs: a URL is imported once its job's import is recorded, failed when
 * finding the job failed; the batch completes once no URL is pending, and a defect stops it with
 * its pending URLs failed.
 */
export const runImport = <R>(batch: ImportBatch, io: ImportIo<R>) => {
  let progress = batch;
  const settle = (index: number, outcome: Settled) => {
    const urls = [...progress.urls];
    const item = urls[index];
    if (!item) throw new Error(`Import batch has no URL ${index}`);
    urls[index] = { url: item.url, ...outcome };
    progress = { ...progress, urls };
  };
  return Effect.gen(function* () {
    // One fetch per item; an item's index is its identity in the race.
    const pending = new Map(
      yield* Effect.forEach(
        progress.urls.entries().filter(([, { status }]) => status === "pending"),
        ([index, { url }]) =>
          Effect.map(
            Restate.fork(
              Restate.result(jobFetching.findOrFetchJob(url)).pipe(
                Restate.map((result) => ({ index, result })),
              ),
            ),
            (fiber) => [index, fiber] as const,
          ),
      ),
    );
    const saved = new Set<JobId>();
    let settled = 0;
    while (pending.size > 0) {
      const { index, result } = yield* Restate.raceAll([...pending.values()].map(Restate.join));
      pending.delete(index);
      if (Result.isFailure(result)) {
        settle(index, { status: "failed", error: importFailureMessages[result.failure._tag] });
      } else {
        const { jobId } = result.success;
        if (!saved.has(jobId)) {
          yield* io.saveJob(result.success);
          saved.add(jobId);
        }
        settle(index, { status: "imported", jobId });
      }
      settled++;
      if (pending.size === 0 || settled % progressChunk === 0) yield* io.saveProgress(progress);
    }
  }).pipe(
    Restate.onError(() =>
      Effect.gen(function* () {
        yield* Effect.logError("Import batch stopped", {
          batchId: batch.batchId,
          invocationId: yield* Restate.currentInvocationId,
        });
        progress = {
          ...progress,
          urls: progress.urls.map((outcome) =>
            outcome.status === "pending"
              ? { url: outcome.url, status: "failed" as const, error: "Import stopped" }
              : outcome,
          ),
        };
        yield* io.saveProgress(progress);
      }),
    ),
  );
};
