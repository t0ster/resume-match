/**
 * Job processing: stored jobs, and URL imports that fetch, prepare and match jobs against the
 * user's ready resumes.
 *
 * Imports run on Restate: {@link jobImports}, keyed by user ID, holds the user's import batches
 * and starts {@link jobImportBatch} for each; the batch reports its progress back to the user's
 * object. A finished batch is removed {@link finishedBatchRetention} after completion or failure.
 * The batch runs the steps its plan returns, each a call to a step service: {@link jobFetching},
 * {@link jobPreparation}, and {@link jobMatching} for each resume's results. Each step is its own
 * invocation with its own retries, so one step's retry never interrupts another.
 *
 * {@link userJobMatching} matches one prepared job against one owned, ready resume on request.
 *
 * {@link jobUrlPreparation} prepares the job at a URL without a user or matching: the import
 * pipeline's find and prepare steps. Callers start it with an idempotency key and read its result
 * by that key.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { Effect, Result, Schema } from "effect";
import { z } from "zod";

import {
  awaitRestate,
  isAttemptEnd,
  raceRestate,
  typedHandler,
  typedObject,
  typedObjectHandler,
  typedService,
} from "#lib/restate-effect";
import { drizzleQueryErrorSchema } from "#packages/db/effect-database";

import {
  JobNotPrepared,
  MatchingIncomplete,
  MatchingResumeNotFound,
  MatchingResumeNotReady,
  importStepErrorSchema,
} from "./lib/errors";
import {
  ImportBatchPlan,
  type ImportBatchPlanUpdate,
  type ImportBatchStep,
  type SettledImportBatchStep,
} from "./lib/import-batch-plan";
import { runImportStep } from "./lib/import-step";
import { findOrFetchJob, jobFetching } from "./lib/job-fetching";
import { computeResumeJobResults, jobMatching } from "./lib/job-matching";
import {
  computeJobClassifierResults,
  computeStructuredJob,
  ensureJobPrepared,
  jobPreparation,
} from "./lib/job-preparation";
import { JobProcessingStore } from "./lib/store";
import {
  importBatchIdSchema,
  importBatchSchema,
  importUrlsInputSchema,
  listImportsOutputSchema,
  matchJobInputSchema,
  prepareJobInputSchema,
  type ImportBatch,
  type JobSummary,
  type MatchJobInput,
} from "./schema";

export { JobProcessingStore, jobProcessingStoreLayer } from "./lib/store";
/** Reads a stored job preparation without triggering computation. */
export const getJobPreparation = Effect.fn("JobProcessing.getJobPreparation")(function* (
  jobId: string,
) {
  return yield* (yield* JobProcessingStore).getJobPreparation(jobId);
});
export { jobFetching, jobMatching, jobPreparation };
export { JobNotPrepared, MatchingIncomplete, MatchingResumeNotFound, MatchingResumeNotReady };

/** A completed or failed batch stays listed, and its batch ID deduplicated, this long. */
const finishedBatchRetention = { days: 1 };

/** Input of `JobImportBatch/run`, sent only by `JobImports/importUrls`: a just-submitted batch. */
const jobImportBatchInputSchema = z.object({ userId: z.string(), batch: importBatchSchema });

/**
 * The import pipeline: finds or fetches each URL's job and prepares it: its structured job and
 * each job classifier result, computing only absent ones. Once the job has its structured job,
 * each ready resume the user had when the batch started is matched against it, without waiting
 * for job classifiers; absent match and match classifier results are computed. Processing
 * resumes require a later import; this batch never waits for them.
 *
 * A URL is ready once its job is prepared: its structured job is stored; failed if that failed.
 * Job classifier and matching failures are not reported. Expected failures are independent; the batch completes once every
 * step settled. A defect stops the batch as failed. Reports progress and the terminal batch
 * status to the user's {@link jobImports}.
 */
export const jobImportBatch = typedService(
  "JobImportBatch",
  {
    /** Imports the batch's URLs and matches the resumes that are ready. */
    run: typedHandler(
      { input: jobImportBatchInputSchema, failure: drizzleQueryErrorSchema },
      Effect.gen(function* () {
        const services = yield* Effect.context<JobProcessingStore>();
        return (ctx, { userId, batch }) =>
          runBatch(ctx, userId, batch).pipe(Effect.provideContext(services));
      }),
    ),
  },
  { ingressPrivate: true },
);

/** {@link jobImportBatch} `run`; any failure but the end of the attempt stops the batch as failed. */
const runBatch = Effect.fn("JobImportBatch.run")(function* (
  ctx: restate.Context,
  userId: string,
  batch: ImportBatch,
) {
  const plan = new ImportBatchPlan(batch);
  return yield* runPlan(ctx, userId, plan).pipe(
    Effect.catchCause((cause) =>
      isAttemptEnd(cause)
        ? Effect.failCause(cause)
        : Effect.gen(function* () {
            ctx.console.error("Import batch stopped", {
              batchId: batch.id,
              invocationId: ctx.request().id,
            });
            yield* jobImports.client(ctx, userId).saveProgress(plan.stop());
            return yield* Effect.failCause(cause);
          }),
    ),
  );
});

/** Runs each step the plan returns, concurrently, and publishes the progress it reports. */
const runPlan = Effect.fn("JobImportBatch.runPlan")(function* (
  ctx: restate.Context,
  userId: string,
  plan: ImportBatchPlan,
) {
  const readyResumeVersionIds = yield* runImportStep(
    ctx,
    "list-ready-resumes",
    (yield* JobProcessingStore).listReadyResumeVersionIds(userId),
    drizzleQueryErrorSchema,
    yield* Effect.context<JobProcessingStore>(),
  );

  /** Starts a step; a defect or cancellation rejects its outcome and stops the batch. */
  const run = (step: ImportBatchStep): restate.RestatePromise<SettledImportBatchStep> => {
    switch (step.kind) {
      case "find-job":
        return findOrFetchJob(ctx, step.url).settled((result) => ({ step, result }));
      case "structure-job":
        return computeStructuredJob(ctx, step.jobId).settled((result) => ({ step, result }));
      case "classify-job":
        return computeJobClassifierResults(ctx, step.jobId).map((_, defect) => {
          if (defect !== undefined) throw defect;
          return { step };
        });
      case "match-job":
        return computeResumeJobResults(ctx, {
          jobId: step.jobId,
          resumeVersionIds: readyResumeVersionIds,
        }).settled(() => ({ step }));
    }
  };

  const pending = new Map<ImportBatchStep, restate.RestatePromise<SettledImportBatchStep>>();
  const apply = ({ steps, progress }: ImportBatchPlanUpdate) => {
    for (const step of steps) pending.set(step, run(step));
    if (progress) ctx.objectSendClient(jobImports.definition, userId).saveProgress(progress);
  };
  apply(plan.start());
  while (pending.size > 0) {
    const settled = yield* raceRestate([...pending.values()]);
    pending.delete(settled.step);
    apply(plan.settle(settled));
  }
});

/** A user's URL import batches, keyed by user ID. */
export const jobImports = typedObject("JobImports", {
  /**
   * Starts importing URLs for the user and returns without waiting; the batch is listed at once.
   * Resubmitting a listed batch ID starts nothing; the first submission's URLs win.
   */
  importUrls: typedObjectHandler.exclusive(
    { input: importUrlsInputSchema.omit({ userId: true }), failure: Schema.Never },
    Effect.succeed((ctx, { batchId, urls }) =>
      Effect.gen(function* () {
        const batches = listImportsOutputSchema.parse(
          (yield* awaitRestate(ctx.get("batches"))) ?? [],
        );
        if (batches.some((batch) => batch.id === batchId)) return { batchId };
        const batch: ImportBatch = {
          id: batchId,
          submittedAt: new Date(yield* awaitRestate(ctx.date.now())).toISOString(),
          status: "running",
          items: [...new Set(urls)].map((url) => ({
            url,
            job: { status: "pending" },
          })),
        };
        ctx.set("batches", [batch, ...batches]);
        ctx.serviceSendClient(jobImportBatch.definition).run({ userId: ctx.key, batch });
        return { batchId };
      }),
    ),
  ),
  /** The user's batches, newest submission first, running and recently completed or failed. */
  listImports: typedObjectHandler.shared(
    { input: z.void(), failure: Schema.Never },
    Effect.succeed((ctx) =>
      Effect.gen(function* () {
        return listImportsOutputSchema.parse((yield* awaitRestate(ctx.get("batches"))) ?? []);
      }),
    ),
  ),
  /**
   * Replaces running progress; terminal batches cannot regress. A completed or failed batch
   * is removed after {@link finishedBatchRetention}.
   */
  saveProgress: typedObjectHandler.exclusive(
    { input: importBatchSchema, failure: Schema.Never, ingressPrivate: true },
    Effect.succeed((ctx, progress) =>
      Effect.gen(function* () {
        const batches = listImportsOutputSchema.parse(
          (yield* awaitRestate(ctx.get("batches"))) ?? [],
        );
        if (batches.find((batch) => batch.id === progress.id)?.status !== "running") return;
        ctx.set(
          "batches",
          batches.map((batch) => (batch.id === progress.id ? progress : batch)),
        );
        if (progress.status !== "running") {
          ctx
            .objectSendClient(jobImports.definition, ctx.key)
            .removeBatch(progress.id, restate.rpc.sendOpts({ delay: finishedBatchRetention }));
        }
      }),
    ),
  ),
  /** Removes a batch from the user's list; sent only by `saveProgress`, delayed. */
  removeBatch: typedObjectHandler.exclusive(
    { input: importBatchIdSchema, failure: Schema.Never, ingressPrivate: true },
    Effect.succeed((ctx, batchId) =>
      Effect.gen(function* () {
        const batches = listImportsOutputSchema.parse(
          (yield* awaitRestate(ctx.get("batches"))) ?? [],
        );
        ctx.set(
          "batches",
          batches.filter((batch) => batch.id !== batchId),
        );
      }),
    ),
  ),
});

/** Expected failures of `UserJobMatching/start`. */
const startErrorSchema = Schema.Union([
  JobNotPrepared,
  MatchingResumeNotFound,
  MatchingResumeNotReady,
  drizzleQueryErrorSchema,
]);

/** Expected failures of `UserJobMatching/matchJob`. */
const matchJobErrorSchema = Schema.Union([...startErrorSchema.members, MatchingIncomplete]);

/**
 * Checks ownership and readiness before accepting or running a matching request; the resume's
 * version to match.
 */
const ensureMatchReady = Effect.fn("UserJobMatching.ensureMatchReady")(function* (
  ctx: restate.Context,
  input: MatchJobInput,
) {
  const version = yield* runImportStep(
    ctx,
    "find-owned-resume-version",
    (yield* JobProcessingStore).findOwnedResumeVersion(input),
    drizzleQueryErrorSchema,
    yield* Effect.context<JobProcessingStore>(),
  );
  if (version === undefined) {
    return yield* new MatchingResumeNotFound({ resumeId: input.resumeId });
  }
  if (version.status !== "ready") {
    return yield* new MatchingResumeNotReady({ resumeId: input.resumeId });
  }
  yield* ensureJobPrepared(ctx, input.jobId);
  return version.resumeVersionId;
});

/**
 * Matches one prepared job against one owned, ready resume on request: the match and every match
 * classifier result, recomputing stored ones, unlike an import batch.
 */
export const userJobMatching = typedService("UserJobMatching", {
  /**
   * Starts `matchJob` and returns without waiting. Rejects inaccessible or processing resumes
   * with {@link MatchingResumeNotFound} or {@link MatchingResumeNotReady}, and jobs without their
   * structured job with {@link JobNotPrepared}.
   */
  start: typedHandler(
    { input: matchJobInputSchema, failure: startErrorSchema },
    Effect.gen(function* () {
      const services = yield* Effect.context<JobProcessingStore>();
      return (ctx, input) =>
        Effect.gen(function* () {
          yield* ensureMatchReady(ctx, input);
          ctx.serviceSendClient(userJobMatching.definition).matchJob(input);
        }).pipe(Effect.provideContext(services));
    }),
  ),
  /**
   * Matches only the requested resume, rechecking ownership and readiness before recomputing
   * every result, and returns once every result is stored. Has the same preconditions as `start`;
   * fails with {@link MatchingIncomplete} when any result could not be computed; the last
   * computation wins.
   */
  matchJob: typedHandler(
    { input: matchJobInputSchema, failure: matchJobErrorSchema },
    Effect.gen(function* () {
      const services = yield* Effect.context<JobProcessingStore>();
      return (ctx, input) =>
        Effect.gen(function* () {
          const resumeVersionId = yield* ensureMatchReady(ctx, input);
          yield* computeResumeJobResults(ctx, {
            jobId: input.jobId,
            resumeVersionIds: [resumeVersionId],
            recompute: true,
          });
        }).pipe(Effect.provideContext(services));
    }),
  ),
});

/**
 * Prepares the job at a URL, without a user or matching: finds or fetches it, then computes its
 * absent structured job and job classifier results, the same steps an import batch runs.
 */
export const jobUrlPreparation = typedService("JobUrlPreparation", {
  /**
   * The job's ID once every step settled; fails when finding the job or its structured job
   * failed. Job classifier failures are not reported. Start it with an idempotency key to read
   * its result later by that key.
   */
  prepareJob: typedHandler(
    { input: prepareJobInputSchema, failure: importStepErrorSchema },
    Effect.succeed((ctx, { url }) =>
      Effect.gen(function* () {
        const jobId = yield* findOrFetchJob(ctx, url);
        const [structured] = yield* awaitRestate(
          restate.RestatePromise.all([
            computeStructuredJob(ctx, jobId).settled((result) => result),
            computeJobClassifierResults(ctx, jobId),
          ]),
        );
        if (Result.isFailure(structured)) return yield* Effect.fail(structured.failure);
        return { jobId };
      }),
    ),
  ),
});

/**
 * Temporary, for debugging (the `/dev-ui` job picker): the 100 latest stored jobs, newest
 * posting first.
 */
export const listLatestJobs = Effect.fn("JobProcessing.listLatestJobs")(
  function* (): Effect.fn.Return<JobSummary[], EffectDrizzleQueryError, JobProcessingStore> {
    return yield* (yield* JobProcessingStore).listLatestJobs();
  },
);
