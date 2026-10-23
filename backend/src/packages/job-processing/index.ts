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
import { Effect } from "effect";
import { z } from "zod";

import type { JobStoreError } from "./lib/errors";
import { isExpectedStepFailure, runImportStep } from "./lib/import-step";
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
  type ImportUrlsOutput,
  type JobSummary,
} from "./schema";

export { type JobStoreError, JobStoreFailed, JobStoreUnavailable } from "./lib/errors";
export { jobFetching, jobMatching, jobPreparation };

/** A completed or failed batch stays listed, and its batch ID deduplicated, this long. */
const finishedBatchRetention = { days: 1 };

/** Input of `JobImportBatch/run`, sent only by `JobImports/importUrls`: a just-submitted batch. */
const jobImportBatchInputSchema = z.object({ userId: z.string(), batch: importBatchSchema });

/** A settled step: its value, or the safe message of its expected failure. */
type StepResult<A> = { ok: true; value: A } | { ok: false; error: string };

/** What a settled step of a batch run reports. */
type BatchEventBody =
  | { kind: "job-found"; index: number; result: StepResult<string> }
  | { kind: "job-structured" | "job-classified"; jobId: string; result: StepResult<void> }
  | { kind: "matched" };

/** A settled step of a batch run, keyed by its step. */
type BatchEvent = { key: string } & BatchEventBody;

/** A settled item's job: ready, or failed with a safe message. */
type SettledItemJob = Exclude<ImportBatch["items"][number]["job"], { status: "pending" }>;

/**
 * A job's preparation within a batch: the items it serves, and its unsettled steps with the first
 * failure so far, or its outcome once every step settled.
 */
type JobPreparationState = { indexes: number[] } & (
  | { status: "preparing"; unsettled: number; error?: string }
  | { status: "settled"; outcome: SettledItemJob }
);

/**
 * The import pipeline: finds or fetches each URL's job and prepares it: its structured job and
 * each job classifier result, computing only absent ones. Once the job has its structured job,
 * each ready resume the user had when the batch started is matched against it, without waiting
 * for job classifiers; absent match and match classifier results are computed. Processing
 * resumes require a later import; this batch never waits for them.
 *
 * A URL is ready once its job is prepared, failed if any preparation step failed; matching
 * failures are not reported. Expected failures are independent; the batch completes once every
 * step settled. A defect stops the batch as failed. Reports progress and the terminal batch
 * status to the user's {@link jobImports}.
 */
export const jobImportBatch = restate.service({
  name: "JobImportBatch",
  handlers: {
    /** Imports the batch's URLs and matches the resumes that are ready. */
    run: restate.handlers.handler(
      { input: restate.serde.schema(jobImportBatchInputSchema) },
      async (ctx: restate.Context, { userId, batch }): Promise<void> => {
        try {
          const publish = () => ctx.objectSendClient(jobImports, userId).saveProgress(batch);
          const fetching = ctx.serviceClient(jobFetching);
          const preparation = ctx.serviceClient(jobPreparation);
          const matching = ctx.serviceClient(jobMatching);

          const readyResumeIds = await runImportStep(
            ctx,
            "list-ready-resumes",
            listReadyResumeIds(userId),
          );

          const pending = new Map<string, restate.RestatePromise<BatchEvent>>();
          /**
           * Awaits one step call as `key`; an expected failure settles it with its safe message,
           * other failures stop the batch.
           */
          const schedule = <A>(
            key: string,
            call: restate.RestatePromise<A>,
            settled: (result: StepResult<A>) => BatchEventBody,
          ) => {
            if (pending.has(key)) throw new Error(`Batch step ${key} scheduled twice`);
            pending.set(
              key,
              call.map((value, failure): BatchEvent => {
                if (failure !== undefined && !isExpectedStepFailure(failure)) throw failure;
                const result: StepResult<A> =
                  failure === undefined
                    ? // SAFETY: Restate omits the failure only for a successful call, with its value.
                      { ok: true, value: value as A }
                    : { ok: false, error: failure.message };
                return { key, ...settled(result) };
              }),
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

          // Two URLs may lead to the same job: prepare and match it once. Returns its step count.
          const jobs = new Map<string, JobPreparationState>();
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
                (result) => ({ kind: "job-classified", jobId, result }),
              );
            }
            return 1 + jobClassifierIds.length;
          };
          // Matching failures stay private: a later import computes what is still absent.
          const match = (jobId: string) => {
            for (const resumeId of readyResumeIds) {
              schedule(
                `match ${resumeId} ${jobId}`,
                matching.matchResume({ resumeId, jobId }),
                () => ({ kind: "matched" }),
              );
              for (const classifier of matchClassifierIds) {
                schedule(
                  `classify ${classifier} ${resumeId} ${jobId}`,
                  matching.classifyResumeJob({ resumeId, jobId, classifier }),
                  () => ({ kind: "matched" }),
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
            const event = await restate.RestatePromise.race([...pending.values()]);
            pending.delete(event.key);
            switch (event.kind) {
              case "job-found": {
                const { result } = event;
                if (!result.ok) {
                  setItem(event.index, { status: "failed", error: result.error });
                  publish();
                  break;
                }
                const jobId = result.value;
                const job = jobs.get(jobId);
                if (job) {
                  job.indexes.push(event.index);
                  if (job.status === "settled") {
                    setItem(event.index, job.outcome);
                    publish();
                  }
                } else {
                  jobs.set(jobId, {
                    indexes: [event.index],
                    status: "preparing",
                    unsettled: prepare(jobId),
                  });
                }
                break;
              }
              case "job-structured":
              case "job-classified": {
                const job = jobs.get(event.jobId);
                if (job?.status !== "preparing")
                  throw new Error(`Batch is not preparing job ${event.jobId}`);
                job.unsettled -= 1;
                if (!event.result.ok) job.error ??= event.result.error;
                // Matching needs only the structured job, not job classifier results.
                if (event.kind === "job-structured" && event.result.ok) match(event.jobId);
                if (job.unsettled === 0) {
                  const outcome: SettledItemJob =
                    job.error === undefined
                      ? { status: "ready", jobId: event.jobId }
                      : { status: "failed", error: job.error };
                  jobs.set(event.jobId, { indexes: job.indexes, status: "settled", outcome });
                  for (const index of job.indexes) setItem(index, outcome);
                  publish();
                }
                break;
              }
              case "matched":
                break;
            }
          }

          batch.status = "completed";
          publish();
        } catch (failure) {
          if (
            ctx.request().attemptCompletedSignal.aborted ||
            restate.internal.isSuspendedError(failure) ||
            !(failure instanceof restate.TerminalError)
          )
            throw failure;
          ctx.console.error("Restate handler stopped", {
            batchId: batch.id,
            invocationId: ctx.request().id,
          });
          batch.status = "failed";
          await ctx.objectClient(jobImports, userId).saveProgress(batch);
          throw failure;
        }
      },
    ),
  },
  options: { ingressPrivate: true },
});

/** A user's URL import batches, keyed by user ID. */
export const jobImports = restate.object({
  name: "JobImports",
  handlers: {
    /**
     * Starts importing URLs for the user and returns without waiting; the batch is listed at once.
     * Resubmitting a listed batch ID starts nothing; the first submission's URLs win.
     */
    importUrls: restate.handlers.object.exclusive(
      { input: restate.serde.schema(importUrlsInputSchema.omit({ userId: true })) },
      async (ctx: restate.ObjectContext, { batchId, urls }): Promise<ImportUrlsOutput> => {
        const batches = listImportsOutputSchema.parse((await ctx.get("batches")) ?? []);
        if (batches.some((batch) => batch.id === batchId)) return { batchId };
        const batch: ImportBatch = {
          id: batchId,
          submittedAt: new Date(await ctx.date.now()).toISOString(),
          status: "running",
          items: [...new Set(urls)].map((url) => ({
            url,
            job: { status: "pending" },
          })),
        };
        ctx.set("batches", [batch, ...batches]);
        ctx.serviceSendClient(jobImportBatch).run({ userId: ctx.key, batch });
        return { batchId };
      },
    ),
    /** The user's batches, newest submission first, running and recently completed or failed. */
    listImports: restate.handlers.object.shared(
      async (ctx: restate.ObjectSharedContext): Promise<ImportBatch[]> =>
        listImportsOutputSchema.parse((await ctx.get("batches")) ?? []),
    ),
    /**
     * Replaces running progress; terminal batches cannot regress. A completed or failed batch
     * is removed after {@link finishedBatchRetention}.
     */
    saveProgress: restate.handlers.object.exclusive(
      { input: restate.serde.schema(importBatchSchema), ingressPrivate: true },
      async (ctx: restate.ObjectContext, progress): Promise<void> => {
        const batches = listImportsOutputSchema.parse((await ctx.get("batches")) ?? []);
        if (batches.find((batch) => batch.id === progress.id)?.status !== "running") return;
        ctx.set(
          "batches",
          batches.map((batch) => (batch.id === progress.id ? progress : batch)),
        );
        if (progress.status !== "running") {
          ctx
            .objectSendClient(jobImports, ctx.key)
            .removeBatch(progress.id, restate.rpc.sendOpts({ delay: finishedBatchRetention }));
        }
      },
    ),
    /** Removes a batch from the user's list; sent only by `saveProgress`, delayed. */
    removeBatch: restate.handlers.object.exclusive(
      { input: restate.serde.schema(importBatchIdSchema), ingressPrivate: true },
      async (ctx: restate.ObjectContext, batchId): Promise<void> => {
        const batches = listImportsOutputSchema.parse((await ctx.get("batches")) ?? []);
        ctx.set(
          "batches",
          batches.filter((batch) => batch.id !== batchId),
        );
      },
    ),
  },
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
