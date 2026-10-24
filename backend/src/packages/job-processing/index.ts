/**
 * Job processing: stored jobs, and URL imports that fetch, prepare and match jobs against the
 * user's ready resumes.
 *
 * Imports run on Restate: {@link jobImports}, keyed by user ID, holds the user's import batches
 * and starts {@link jobImportBatch} for each; the batch reports its progress back to the user's
 * object. A finished batch is removed {@link finishedBatchRetention} after completion or failure.
 * The batch calls one step service per kind of work: {@link jobFetching}, {@link jobPreparation}
 * and {@link jobMatching}. Each step is its own invocation with its own retries, so one step's
 * retry never interrupts another.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";
import { Effect, Result, Schema } from "effect";
import { z } from "zod";

import {
  type RestateCall,
  awaitRestate,
  isAttemptEnd,
  raceRestate,
  typedHandler,
  typedObject,
  typedObjectHandler,
  typedService,
} from "#lib/restate-effect";

import {
  type FindJobError,
  type ImportStepError,
  type JobStoreError,
  type StructureJobError,
  jobStoreErrorSchema,
} from "./lib/errors";
import { runImportStep } from "./lib/import-step";
import { jobFetching, jobMatching, jobPreparation } from "./lib/step-services";
import {
  jobClassifierIds,
  listReadyResumeIds,
  listLatestJobs as listStoredLatestJobs,
  matchClassifierIds,
} from "./lib/store";
import {
  importBatchIdSchema,
  importBatchSchema,
  importUrlsInputSchema,
  listImportsOutputSchema,
  type ImportBatch,
  type JobSummary,
} from "./schema";

export { type JobStoreError, JobStoreFailed, JobStoreUnavailable } from "./lib/errors";
export { jobFetching, jobMatching, jobPreparation };
export { JobNotPrepared, MatchingIncomplete } from "./lib/errors";

/** A completed or failed batch stays listed, and its batch ID deduplicated, this long. */
const finishedBatchRetention = { days: 1 };

/** Input of `JobImportBatch/run`, sent only by `JobImports/importUrls`: a just-submitted batch. */
const jobImportBatchInputSchema = z.object({ userId: z.string(), batch: importBatchSchema });

/** Safe progress messages by failure tag; error contents are never shown. */
const importFailureMessages = {
  UnsupportedJobSite: "Unsupported job site",
  NotAJobPageUrl: "Not a job page URL",
  JobPageNotFound: "Job page not found",
  JobPageUnavailable: "Job page could not be fetched",
  JobPageRequestRejected: "Job page request was rejected",
  JobPageUnreadable: "Job page could not be read",
  JobConversionFailed: "Job posting could not be converted",
  JobStoreFailed: "Job results could not be stored or loaded",
  JobStoreUnavailable: "Job results could not be stored or loaded",
  ModelUnavailable: "Model service is unavailable",
  ModelRequestRejected: "Model request was rejected",
  ModelRefused: "Model declined to process this content",
  ModelOutputInvalid: "Model returned an unusable result",
  StructuredJobEvidenceNotFound: "Extracted job evidence could not be verified",
} as const satisfies Record<ImportStepError["_tag"], string>;

/** What a settled step of a batch run reports. */
type BatchEventBody =
  | { kind: "job-found"; index: number; result: Result.Result<string, FindJobError> }
  | { kind: "job-structured"; jobId: string; result: Result.Result<void, StructureJobError> }
  // Job classifiers, matches and match classifiers: their failures stay private.
  | { kind: "private" };

/** A settled step of a batch run, keyed by its step. */
type BatchEvent = { key: string } & BatchEventBody;

/** A settled item's job: ready, or failed with a safe message. */
type SettledItemJob = Exclude<ImportBatch["items"][number]["job"], { status: "pending" }>;

/** A job within a batch: the items it serves, and its outcome once its structure step settled. */
interface BatchJob {
  indexes: number[];
  outcome?: SettledItemJob;
}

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
const runBatch = Effect.fn("JobImportBatch.run")(
  function* (ctx: restate.Context, userId: string, batch: ImportBatch) {
    const publish = () => ctx.objectSendClient(jobImports.definition, userId).saveProgress(batch);
    const fetching = jobFetching.client(ctx);
    const preparation = jobPreparation.client(ctx);
    const matching = jobMatching.client(ctx);

    const readyResumeIds = yield* runImportStep(
      ctx,
      "list-ready-resumes",
      listReadyResumeIds(userId),
      jobStoreErrorSchema,
    );

    const pending = new Map<string, restate.RestatePromise<BatchEvent>>();
    /** Awaits one step call as `key`; a defect or cancellation stops the batch. */
    const schedule = <A, E>(
      key: string,
      call: RestateCall<A, E>,
      settled: (result: Result.Result<A, E>) => BatchEventBody,
    ) => {
      if (pending.has(key)) throw new Error(`Batch step ${key} scheduled twice`);
      pending.set(
        key,
        call.settled((result): BatchEvent => ({ key, ...settled(result) })),
      );
    };

    // Find every URL's job concurrently.
    batch.items.forEach(({ url }, index) => {
      schedule(`find ${url}`, fetching.findOrFetchJob(url), (result) => ({
        kind: "job-found",
        index,
        result,
      }));
    });

    // Two URLs may lead to the same job: prepare and match it once.
    const jobs = new Map<string, BatchJob>();
    const prepare = (jobId: string) => {
      schedule(`structure ${jobId}`, preparation.structureJob(jobId), (result) => ({
        kind: "job-structured",
        jobId,
        result,
      }));
      for (const classifier of jobClassifierIds) {
        schedule(
          `classify ${classifier} ${jobId}`,
          preparation.classifyJob({ jobId, classifier }),
          () => ({ kind: "private" }),
        );
      }
    };
    // Matching failures stay private: a later import computes what is still absent.
    const match = (jobId: string) => {
      for (const resumeId of readyResumeIds) {
        schedule(`match ${resumeId} ${jobId}`, matching.matchResume({ resumeId, jobId }), () => ({
          kind: "private",
        }));
        for (const classifier of matchClassifierIds) {
          schedule(
            `classify ${classifier} ${resumeId} ${jobId}`,
            matching.classifyResumeJob({ resumeId, jobId, classifier }),
            () => ({ kind: "private" }),
          );
        }
      }
    };
    const setItem = (index: number, job: ImportBatch["items"][number]["job"]) => {
      const item = batch.items[index];
      if (!item) throw new Error(`Batch has no item ${index}`);
      item.job = job;
    };

    while (pending.size > 0) {
      const event = yield* raceRestate([...pending.values()]);
      pending.delete(event.key);
      switch (event.kind) {
        case "job-found": {
          const { result } = event;
          if (Result.isFailure(result)) {
            const error = importFailureMessages[result.failure._tag];
            setItem(event.index, { status: "failed", error });
            publish();
            break;
          }
          const jobId = result.success;
          const job = jobs.get(jobId);
          if (job) {
            job.indexes.push(event.index);
            if (job.outcome) {
              setItem(event.index, job.outcome);
              publish();
            }
          } else {
            jobs.set(jobId, { indexes: [event.index] });
            prepare(jobId);
          }
          break;
        }
        case "job-structured": {
          const job = jobs.get(event.jobId);
          if (!job) throw new Error(`Batch is not preparing job ${event.jobId}`);
          // The structured job prepares the job; job classifiers do not hold up matching.
          const { result } = event;
          if (Result.isSuccess(result)) match(event.jobId);
          job.outcome = Result.isSuccess(result)
            ? { status: "ready", jobId: event.jobId }
            : { status: "failed", error: importFailureMessages[result.failure._tag] };
          for (const index of job.indexes) setItem(index, job.outcome);
          publish();
          break;
        }
        case "private":
          break;
      }
    }

    batch.status = "completed";
    publish();
  },
  (body, ctx, userId, batch) =>
    body.pipe(
      Effect.catchCause((cause) =>
        isAttemptEnd(cause)
          ? Effect.failCause(cause)
          : Effect.gen(function* () {
              ctx.console.error("Import batch stopped", {
                batchId: batch.id,
                invocationId: ctx.request().id,
              });
              batch.status = "failed";
              yield* jobImports.client(ctx, userId).saveProgress(batch);
              return yield* Effect.failCause(cause);
            }),
      ),
    ),
);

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

/**
 * Temporary, for debugging (the `/dev-ui` job picker): the 100 latest stored jobs, newest
 * posting first.
 */
export const listLatestJobs = Effect.fn("JobProcessing.listLatestJobs")(
  function* (): Effect.fn.Return<JobSummary[], JobStoreError> {
    return yield* listStoredLatestJobs();
  },
);
