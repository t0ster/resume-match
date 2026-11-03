/**
 * Job processing: URL imports that fetch, prepare and match jobs against the user's ready resumes,
 * and matching on request; job-catalog fetches and prepares the jobs. Work runs on Restate; operations return
 * once it is started. Infrastructure failures are defects; callers see only domain errors.
 */
export * as JobProcessing from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import type { ResumeNotFound, ResumeNotReady } from "#packages/profile/schema";

import { JobProcessingRestate } from "./restate";
import type * as JobProcessingSchema from "./schema";

export interface Interface {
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
}

export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-processing/JobProcessing",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    // Bound to the process transport (ingress): calls are never journaled, even inside a handler.
    const jobImports = Restate.Client.orDie(
      yield* Restate.makeClient(JobProcessingRestate.JobImports),
    );
    const matchRecomputation = Restate.Client.orDie(
      yield* Restate.makeClient(JobProcessingRestate.MatchRecomputation),
    );

    return Service.of({
      importUrls: Effect.fn("JobProcessing.importUrls")(({ userId, ...input }) =>
        jobImports.key(userId).importUrls(input),
      ),
      listImports: Effect.fn("JobProcessing.listImports")(({ userId }) =>
        jobImports.key(userId).listImports(undefined),
      ),
      recomputeMatch: Effect.fn("JobProcessing.recomputeMatch")((input) =>
        matchRecomputation.start(input),
      ),
    });
  }),
);
