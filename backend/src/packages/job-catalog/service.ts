/** The job catalog service, its interface and layer. */
export * as JobCatalog from "./service";

import type { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import type { JobId } from "#packages/structured-job/schema";

import { JobCatalogStore } from "./lib/store";
import type * as JobCatalogSchema from "./schema";
import { JobNotFound } from "./schema";

/** Operations on global stored job postings. */
export interface Interface {
  /** Temporary, for debugging (the `/dev-ui` job picker): the 100 latest stored jobs, newest posting first. */
  readonly listLatestJobs: () => Effect.Effect<ReadonlyArray<JobCatalogSchema.JobSummary>>;
  /** A stored job posting with its Job Markdown. */
  readonly getJob: (
    jobId: JobId,
  ) => Effect.Effect<JobCatalogSchema.CatalogJob, JobCatalogSchema.JobNotFound>;
}

/**
 * Job catalog: crawls job postings by URL (via job-scraper), normalizes them to jobs and persists
 * them (the `catalog.jobs` table, owned by job-catalog). Fetching runs on Restate
 * (`./restate`). Infrastructure failures are defects.
 */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-catalog/JobCatalog",
) {}

/** The job catalog backed by its `jobs` table store. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* JobCatalogStore.Service;

    return Service.of({
      listLatestJobs: Effect.fn("JobCatalog.listLatestJobs")(() => store.listLatestJobs()),
      getJob: Effect.fn("JobCatalog.getJob")(function* (jobId) {
        const job = yield* store.findJob(jobId);
        if (!job) return yield* new JobNotFound({ jobId });
        return job;
      }),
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
