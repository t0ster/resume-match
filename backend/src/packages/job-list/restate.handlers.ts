/**
 * Implements the job list's Restate contracts; {@link JobListRestateHandlers} registers them with
 * the Restate endpoint.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";

import { JobListStore } from "./lib/store";
import { JobListSync } from "./restate";

/** Runs one store write as a journaled step. */
const step = (name: string, write: Effect.Effect<void, never, JobListStore.Service>) =>
  Restate.run(name, write, { success: Schema.Void, error: Schema.Never });

/** Retries without an attempt limit, backing off to one minute. */
const unlimitedRetry = {
  initialInterval: "1 second",
  maxInterval: "1 minute",
  exponentiationFactor: 2,
} as const;

const jobListSyncHandlers = JobListSync.toLayer(
  {
    onJobImported: (event) =>
      Effect.gen(function* () {
        const store = yield* JobListStore.Service;
        yield* step("save-job-posting", store.saveJobPosting(event));
        yield* step("save-entry", store.saveEntry(event.profileId, event.jobId));
      }),
    onJobAnalysisChanged: (event) =>
      Effect.flatMap(JobListStore.Service, (store) =>
        step("save-job-classifiers", store.saveJobClassifiers(event)),
      ),
    onMatchChanged: (event) =>
      Effect.flatMap(JobListStore.Service, (store) =>
        step("save-match-list-item", store.saveMatchListItem(event)),
      ),
  },
  /*
   * A dropped event would leave the job list stale, so never fail for good: the step and the
   * invocation retry without an attempt limit, backing off to one minute; a persistent defect
   * retries, then pauses rather than permanently failing. The upserts are revision-guarded, so
   * retries are harmless.
   */
  { runRetry: unlimitedRetry, retryPolicy: unlimitedRetry },
);

/** The job list's Restate handlers, with their dependencies. */
export const JobListRestateHandlers = jobListSyncHandlers.pipe(Layer.provide(JobListStore.layer));
