/** The job catalog service, its interface and layer. */
export * as JobCatalog from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import type { JobId } from "#packages/structured-job/schema";

import { JobCatalogStore } from "./lib/store";
import { JobCatalogRestate } from "./restate";
import type * as JobCatalogSchema from "./schema";

/** Operations on global stored jobs. */
export interface Interface {
  /** Temporary, for debugging (the `/dev-ui` job picker): the 100 latest stored jobs, newest posting first. */
  readonly listLatestJobs: () => Effect.Effect<ReadonlyArray<JobCatalogSchema.JobSummary>>;
  /**
   * Starts preparing the job at a URL, without a user or matching. Retries of one logical request
   * reuse `input.requestId` and start it once.
   */
  readonly prepareJob: (input: JobCatalogSchema.PrepareJobInput) => Effect.Effect<void>;
  /** A stored job's Job Markdown and its preparation results so far; dies when the job is absent. */
  readonly findJobPreparation: (
    jobId: JobId,
  ) => Effect.Effect<JobCatalogStore.JobPreparation & { markdown: string }>;
  /**
   * The stored jobs among `jobIds`, without Job Markdown, with structured job and job classifier
   * results; in no particular order, absent IDs skipped.
   */
  readonly getJobs: (
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<JobCatalogStore.CatalogJob>>;
  /** Whether the job is stored with its structured job: prepared for matching. */
  readonly isJobStructured: (jobId: JobId) => Effect.Effect<boolean>;
}

/**
 * Job catalog: crawls job postings by URL (via job-scraper), normalizes them to jobs and persists
 * them (the `jobs` table, owned by job-catalog) with their structured job and job classifier
 * results. Preparation runs on Restate; `prepareJob` returns once it is started. Infrastructure
 * failures are defects.
 */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-catalog/JobCatalog",
) {}

/** The job catalog backed by its `jobs` table store and a Restate ingress client. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* JobCatalogStore.Service;
    // Bound to the process transport (ingress): calls are never journaled, even inside a handler.
    const jobUrlPreparation = Restate.Client.orDie(
      yield* Restate.makeClient(JobCatalogRestate.JobUrlPreparation),
    );

    return Service.of({
      listLatestJobs: Effect.fn("JobCatalog.listLatestJobs")(() => store.listLatestJobs()),
      prepareJob: Effect.fn("JobCatalog.prepareJob")(({ requestId, ...input }) =>
        jobUrlPreparation
          .prepareJob(input, { discard: true, idempotencyKey: requestId })
          .pipe(Effect.asVoid),
      ),
      findJobPreparation: Effect.fn("JobCatalog.findJobPreparation")((jobId) =>
        store.findJobPreparation(jobId),
      ),
      getJobs: Effect.fn("JobCatalog.getJobs")((jobIds) => store.getJobs(jobIds)),
      isJobStructured: Effect.fn("JobCatalog.isJobStructured")((jobId) =>
        store.isJobStructured(jobId),
      ),
    });
  }),
).pipe(Layer.provide(JobCatalogStore.layer));

/** Reacts to job writes from the job catalog's durable steps. */
export interface JobChangedListenerInterface {
  /**
   * Called after every write step of a job, and by backfill, from inside a Restate handler; the
   * Restate transport resolves per invocation, so the listener's Restate calls are journaled.
   */
  readonly jobChanged: (
    event: JobCatalogSchema.JobChanged,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/** Receives {@link JobCatalogSchema.JobChanged}; provided by the Restate endpoint that serves job-catalog. */
export class JobChangedListener extends Context.Service<
  JobChangedListener,
  JobChangedListenerInterface
>()("resume-match/job-catalog/JobChangedListener") {}
