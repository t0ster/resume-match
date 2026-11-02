/**
 * Job processing: stored jobs, URL imports that fetch, prepare and match jobs against the user's
 * ready resumes, and matching or preparation on request. Work runs on Restate; operations return
 * once it is started. Infrastructure failures are defects; callers see only domain errors.
 */
export * as JobProcessing from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import type { ResumeNotFound, ResumeNotReady } from "#packages/profile/schema";

import { JobProcessingStore } from "./lib/store";
import { JobProcessingRestate } from "./restate";
import type * as JobProcessingSchema from "./schema";

export interface Interface {
  /** Temporary, for debugging (the `/dev-ui` job picker): the 100 latest stored jobs, newest posting first. */
  readonly listLatestJobs: () => Effect.Effect<ReadonlyArray<JobProcessingSchema.JobSummary>>;
  /**
   * Starts importing URLs for the user and returns without waiting; the batch is listed at once.
   * Resubmitting a listed batch ID starts nothing; the first submission's URLs win.
   */
  readonly importUrls: (
    input: JobProcessingSchema.ImportUrlsInput,
  ) => Effect.Effect<JobProcessingSchema.ImportUrlsOutput>;
  /** The user's import batches, newest submission first: running, and recently finished. */
  readonly listImports: (
    input: JobProcessingSchema.ListImportsInput,
  ) => Effect.Effect<ReadonlyArray<JobProcessingSchema.ImportBatch>>;
  /**
   * Starts matching a prepared job against one of the user's ready resumes, recomputing stored
   * results; each match's outcome appears in the job list.
   */
  readonly recomputeMatch: (
    input: JobProcessingSchema.RecomputeMatchInput,
  ) => Effect.Effect<void, ResumeNotFound | ResumeNotReady | JobProcessingSchema.JobNotPrepared>;
  /**
   * Starts preparing the job at a URL, without a user or matching. Retries of one logical request
   * reuse `input.requestId` and start it once.
   */
  readonly prepareJob: (input: JobProcessingSchema.PrepareJobInput) => Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-processing/JobProcessing",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* JobProcessingStore.Service;
    // Bound to the process transport (ingress): calls are never journaled, even inside a handler.
    const jobImports = Restate.Client.orDie(
      yield* Restate.makeClient(JobProcessingRestate.JobImports),
    );
    const matchRecomputation = Restate.Client.orDie(
      yield* Restate.makeClient(JobProcessingRestate.MatchRecomputation),
    );
    const jobUrlPreparation = Restate.Client.orDie(
      yield* Restate.makeClient(JobProcessingRestate.JobUrlPreparation),
    );

    return Service.of({
      listLatestJobs: Effect.fn("JobProcessing.listLatestJobs")(() => store.listLatestJobs()),
      importUrls: Effect.fn("JobProcessing.importUrls")(({ userId, ...input }) =>
        jobImports.key(userId).importUrls(input),
      ),
      listImports: Effect.fn("JobProcessing.listImports")(({ userId }) =>
        jobImports.key(userId).listImports(undefined),
      ),
      recomputeMatch: Effect.fn("JobProcessing.recomputeMatch")((input) =>
        matchRecomputation.start(input),
      ),
      prepareJob: Effect.fn("JobProcessing.prepareJob")(({ requestId, ...input }) =>
        jobUrlPreparation
          .prepareJob(input, { discard: true, idempotencyKey: requestId })
          .pipe(Effect.asVoid),
      ),
    });
  }),
).pipe(Layer.provide(JobProcessingStore.layer));
