/** The pipeline service, its interface and layer, and its event ports. */
export * as Pipeline from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import type { ProfileId, ResumeVersionId } from "#packages/profile/schema";
import type { JobId } from "#packages/structured-job/schema";

import { type MatchDetail, PipelineStore } from "./lib/store";
import { PipelineRestate } from "./restate";
import type * as PipelineSchema from "./schema";

/** URL imports, and reads of job analyses and matches for other modules. */
export interface Interface {
  /**
   * Starts importing URLs for the user and returns without waiting; the batch is listed at once.
   * Resubmitting a listed batch ID starts nothing; the first submission's URLs win.
   */
  readonly importUrls: (
    input: PipelineSchema.ImportUrlsInput,
  ) => Effect.Effect<PipelineSchema.ImportUrlsOutput>;
  /** The user's import batches, newest submission first: running, and recently finished. */
  readonly listImports: (
    input: PipelineSchema.ListImportsInput,
  ) => Effect.Effect<ReadonlyArray<PipelineSchema.ImportBatch>>;
  /** Stored job analyses of any of the jobs; jobs never analyzed are omitted. */
  readonly listJobAnalyses: (
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<PipelineSchema.JobAnalysis>>;
  /** Stored resume analyses of any of the versions; versions never analyzed are omitted. */
  readonly listResumeAnalyses: (
    resumeVersionIds: ReadonlyArray<ResumeVersionId>,
  ) => Effect.Effect<ReadonlyArray<PipelineSchema.ResumeAnalysis>>;
  /**
   * The match of one of the profile's resume versions for a job; undefined when absent or not
   * the profile's. List visibility is the caller's.
   */
  readonly getMatch: (
    profileId: ProfileId,
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<MatchDetail | undefined>;
}

/**
 * Pipeline: turns postings and resumes into job analyses and matches. Imports URLs per user, keeps
 * the import log that scopes matching, analyzes jobs and matches each user's imported jobs with
 * their analyzed resume versions; structures resume versions. Runs on Restate (`./restate`); publishes `JobImported`,
 * `JobAnalysisChanged` and `MatchChanged`. Infrastructure failures are defects.
 */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/pipeline/Pipeline",
) {}

/** The pipeline backed by its store and Restate ingress clients. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* PipelineStore.Service;
    // Bound to the process transport (ingress): calls are never journaled, even inside a handler.
    const jobImports = Restate.Client.orDie(yield* Restate.makeClient(PipelineRestate.JobImports));

    return Service.of({
      importUrls: Effect.fn("Pipeline.importUrls")(({ userId, ...input }) =>
        jobImports.key(userId).importUrls(input),
      ),
      listImports: Effect.fn("Pipeline.listImports")(({ userId }) =>
        jobImports.key(userId).listImports(undefined),
      ),
      listJobAnalyses: Effect.fn("Pipeline.listJobAnalyses")((jobIds) =>
        store.findJobAnalyses(jobIds),
      ),
      listResumeAnalyses: Effect.fn("Pipeline.listResumeAnalyses")((resumeVersionIds) =>
        store.findResumeAnalyses(resumeVersionIds),
      ),
      getMatch: Effect.fn("Pipeline.getMatch")((profileId, resumeVersionId, jobId) =>
        store.findMatch(profileId, resumeVersionId, jobId),
      ),
    });
  }),
).pipe(Layer.provide(PipelineStore.layer));

/**
 * Pipeline's event ports. Each is called from inside a Restate handler after the write it reports;
 * the Restate transport resolves per invocation, so the listener's calls are journaled. Provided
 * by the Restate endpoint that serves pipeline.
 */
export interface JobImportedListenerInterface {
  readonly jobImported: (
    event: PipelineSchema.JobImported,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/** Receives {@link PipelineSchema.JobImported}. */
export class JobImportedListener extends Context.Service<
  JobImportedListener,
  JobImportedListenerInterface
>()("resume-match/pipeline/JobImportedListener") {}

export interface JobAnalysisChangedListenerInterface {
  readonly jobAnalysisChanged: (
    event: PipelineSchema.JobAnalysisChanged,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/** Receives {@link PipelineSchema.JobAnalysisChanged}. */
export class JobAnalysisChangedListener extends Context.Service<
  JobAnalysisChangedListener,
  JobAnalysisChangedListenerInterface
>()("resume-match/pipeline/JobAnalysisChangedListener") {}

export interface MatchChangedListenerInterface {
  readonly matchChanged: (
    event: PipelineSchema.MatchChanged,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/** Receives {@link PipelineSchema.MatchChanged}. */
export class MatchChangedListener extends Context.Service<
  MatchChangedListener,
  MatchChangedListenerInterface
>()("resume-match/pipeline/MatchChangedListener") {}
