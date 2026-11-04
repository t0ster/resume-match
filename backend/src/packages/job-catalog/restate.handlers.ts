/**
 * Implements the job catalog's Restate contracts; {@link JobCatalogRestateHandlers} registers
 * them with the Restate endpoint. A defect fails the invocation at once, and its caller dies too.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";

import { type JobId, jobIdSchema } from "#packages/structured-job/schema";

import { findOrFetchStoredJob } from "./lib/job-fetching";
import { JobSources } from "./lib/sources/service";
import { JobCatalogStore } from "./lib/store";
import { type FindJobError, findJobError, JobCatalogBackfill, JobFetching } from "./restate";
import { type JobChanged, jobChangedSchema } from "./schema";
import { JobChangedListener } from "./service";

/**
 * Every handler: steps get three attempts, the first retry after two seconds, then a defect fails
 * the invocation at once, so callers die or get an error instead of waiting.
 */
const handlerOptions = {
  onDefect: "fail",
  runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
} as const;

/** Jobs read per journaled step by `backfillJobChanges`. */
const backfillBatchSize = 100;

/**
 * Whether another attempt may succeed, per find-job failure tag: only temporary outages. Every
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
} as const satisfies Record<FindJobError["_tag"], boolean>;

/**
 * After a job write step (or one that skipped its write): reads the job's persisted list facts and
 * revision in a separate journaled step, then sends them to the listener outside the step, so the
 * send is journaled once. Write steps keep their names and results, for replay of older journals.
 */
const notifyJobChanged = (jobId: JobId) =>
  Effect.gen(function* () {
    const store = yield* JobCatalogStore.Service;
    const change = yield* Restate.run("read-job-snapshot", store.findJobChange(jobId), {
      success: jobChangedSchema,
      error: Schema.Never,
    });
    yield* (yield* JobChangedListener).jobChanged(change);
  });

const jobFetchingHandlers = JobFetching.toLayer(
  {
    findOrFetchJob: (url) =>
      Restate.run("find-or-fetch-job", findOrFetchStoredJob(url), {
        success: jobIdSchema,
        error: findJobError,
        retry: { while: (error: FindJobError) => retryableFindJobErrors[error._tag] },
      }).pipe(Effect.tap(notifyJobChanged)),
  },
  handlerOptions,
);

const jobCatalogBackfillHandlers = JobCatalogBackfill.toLayer(
  {
    backfillJobChanges: () =>
      Effect.gen(function* () {
        const store = yield* JobCatalogStore.Service;
        const listener = yield* JobChangedListener;
        let afterJobId: JobId | null = null;
        let jobs = 0;
        for (let batch = 0; ; batch++) {
          const changes: ReadonlyArray<JobChanged> = yield* Restate.run(
            `read-job-changes-${batch}`,
            store.listJobChanges(afterJobId, backfillBatchSize),
            { success: Schema.Array(jobChangedSchema), error: Schema.Never },
          );
          for (const change of changes) yield* listener.jobChanged(change);
          jobs += changes.length;
          const last = changes.at(-1);
          if (!last || changes.length < backfillBatchSize) return { jobs };
          afterJobId = last.jobId;
        }
      }),
  },
  handlerOptions,
);

/** The job catalog's Restate handlers, with their dependencies. */
export const JobCatalogRestateHandlers = Layer.mergeAll(
  jobFetchingHandlers,
  jobCatalogBackfillHandlers,
).pipe(Layer.provide([JobCatalogStore.layer, JobSources.layer]));
