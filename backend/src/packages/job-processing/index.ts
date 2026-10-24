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
 * {@link userJobMatching} matches one prepared job against a user's ready resumes on request.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";
import { Effect, Schema } from "effect";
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

import {
  JobNotPrepared,
  type JobStoreError,
  MatchingIncomplete,
  jobStoreErrorSchema,
} from "./lib/errors";
import {
  ImportBatchPlan,
  type ImportBatchPlanUpdate,
  type ImportBatchStep,
  type SettledImportBatchStep,
} from "./lib/import-batch-plan";
import { runImportStep } from "./lib/import-step";
import { computeResumeJobResults, jobMatching } from "./lib/resume-job-results";
import { jobFetching, jobPreparation } from "./lib/step-services";
import {
  isJobStructured,
  listReadyResumeIds,
  listLatestJobs as listStoredLatestJobs,
} from "./lib/store";
import {
  importBatchIdSchema,
  importBatchSchema,
  importUrlsInputSchema,
  listImportsOutputSchema,
  matchJobInputSchema,
  type ImportBatch,
  type JobSummary,
} from "./schema";

export { type JobStoreError, JobStoreFailed, JobStoreUnavailable } from "./lib/errors";
export { jobFetching, jobMatching, jobPreparation };
export { JobNotPrepared, MatchingIncomplete };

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
      { input: jobImportBatchInputSchema, failure: jobStoreErrorSchema },
      (ctx, { userId, batch }) => runBatch(ctx, userId, batch),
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
  const fetching = jobFetching.client(ctx);
  const preparation = jobPreparation.client(ctx);
  const readyResumeIds = yield* runImportStep(
    ctx,
    "list-ready-resumes",
    listReadyResumeIds(userId),
    jobStoreErrorSchema,
  );

  /** Starts a step; a defect or cancellation rejects its outcome and stops the batch. */
  const run = (step: ImportBatchStep): restate.RestatePromise<SettledImportBatchStep> => {
    switch (step.kind) {
      case "find-job":
        return fetching.findOrFetchJob(step.url).settled((result) => ({ step, result }));
      case "structure-job":
        return preparation.structureJob(step.jobId).settled((result) => ({ step, result }));
      case "classify-job":
        return preparation
          .classifyJob({ jobId: step.jobId, classifier: step.classifier })
          .settled(() => ({ step }));
      case "match-job":
        return computeResumeJobResults(ctx, {
          jobId: step.jobId,
          resumeIds: readyResumeIds,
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
    function* (ctx, { batchId, urls }) {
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
    },
  ),
  /** The user's batches, newest submission first, running and recently completed or failed. */
  listImports: typedObjectHandler.shared({ failure: Schema.Never }, function* (ctx) {
    return listImportsOutputSchema.parse((yield* awaitRestate(ctx.get("batches"))) ?? []);
  }),
  /**
   * Replaces running progress; terminal batches cannot regress. A completed or failed batch
   * is removed after {@link finishedBatchRetention}.
   */
  saveProgress: typedObjectHandler.exclusive(
    { input: importBatchSchema, failure: Schema.Never, ingressPrivate: true },
    function* (ctx, progress) {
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
    },
  ),
  /** Removes a batch from the user's list; sent only by `saveProgress`, delayed. */
  removeBatch: typedObjectHandler.exclusive(
    { input: importBatchIdSchema, failure: Schema.Never, ingressPrivate: true },
    function* (ctx, batchId) {
      const batches = listImportsOutputSchema.parse(
        (yield* awaitRestate(ctx.get("batches"))) ?? [],
      );
      ctx.set(
        "batches",
        batches.filter((batch) => batch.id !== batchId),
      );
    },
  ),
});

/** Expected failures of `UserJobMatching/start`. */
const startErrorSchema = Schema.Union([JobNotPrepared, ...jobStoreErrorSchema.members]);

/** Expected failures of `UserJobMatching/matchJob`. */
const matchJobErrorSchema = Schema.Union([...startErrorSchema.members, MatchingIncomplete]);

/** Fails with {@link JobNotPrepared} unless the job is stored with its structured job. */
const ensureJobPrepared = Effect.fn("UserJobMatching.ensureJobPrepared")(function* (
  ctx: restate.Context,
  jobId: string,
) {
  const prepared = yield* runImportStep(
    ctx,
    "is-job-structured",
    isJobStructured(jobId),
    jobStoreErrorSchema,
  );
  if (!prepared) return yield* new JobNotPrepared({ jobId });
});

/**
 * Matches one prepared job against a user's resumes on request: the match and every match
 * classifier result, computing only absent ones, as an import batch does.
 */
export const userJobMatching = typedService("UserJobMatching", {
  /**
   * Starts `matchJob` and returns without waiting; fails with {@link JobNotPrepared} when the job
   * is not stored with its structured job.
   */
  start: typedHandler(
    { input: matchJobInputSchema, failure: startErrorSchema },
    function* (ctx, input) {
      yield* ensureJobPrepared(ctx, input.jobId);
      ctx.serviceSendClient(userJobMatching.definition).matchJob(input);
    },
  ),
  /**
   * Matches the job against each ready, non-deleted resume the user has when the call starts,
   * and returns once every result is stored. Fails with {@link JobNotPrepared} when the job is
   * not stored with its structured job, and with {@link MatchingIncomplete} when any result
   * could not be computed; stored results are kept.
   */
  matchJob: typedHandler(
    { input: matchJobInputSchema, failure: matchJobErrorSchema },
    function* (ctx, { userId, jobId }) {
      yield* ensureJobPrepared(ctx, jobId);
      const resumeIds = yield* runImportStep(
        ctx,
        "list-ready-resumes",
        listReadyResumeIds(userId),
        jobStoreErrorSchema,
      );
      yield* computeResumeJobResults(ctx, { jobId, resumeIds });
    },
  ),
});

/**
 * Temporary, for debugging (the `/dev-ui` job picker): the 100 latest stored jobs, newest
 * posting first.
 */
export const listLatestJobs = Effect.fn("JobProcessing.listLatestJobs")(
  function* (): Effect.fn.Return<JobSummary[], JobStoreError> {
    return yield* listStoredLatestJobs();
  },
);
