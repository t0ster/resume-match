/**
 * Job processing: stored jobs, and URL imports that fetch, prepare and match jobs against the
 * user's ready resumes.
 *
 * Imports run on Restate: {@link jobImports}, keyed by user ID, holds the user's import batches
 * and starts {@link jobImportBatch} for each; the batch reports its progress back to the user's
 * object. A finished batch is removed {@link finishedBatchRetention} after completion or failure.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";
import { Effect } from "effect";
import { z } from "zod";

import { runRestateEffect } from "#lib/restate-effect";

import type { JobStoreError } from "./lib/errors";
import {
  type ImportJobError,
  type MatchImportedJobError,
  importJobFromUrl,
  matchImportedJob,
} from "./lib/job-import";
import { listReadyResumeIds, listLatestJobs as listStoredLatestJobs } from "./lib/store";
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

type JobImportStepError = ImportJobError | MatchImportedJobError;

const jobImportFailureMessages = {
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
} as const satisfies Record<JobImportStepError["_tag"], string>;

/** Retry decisions use typed failures, before Restate serializes them. */
function isRetryableImportFailure(failure: JobImportStepError): boolean {
  return (
    failure._tag === "ModelUnavailable" ||
    failure._tag === "ModelOutputInvalid" ||
    failure._tag === "StructuredJobEvidenceNotFound" ||
    failure._tag === "JobPageUnavailable" ||
    failure._tag === "JobStoreUnavailable"
  );
}

/** A completed or failed batch stays listed, and its batch ID deduplicated, this long. */
const finishedBatchRetention = { days: 1 };

/** Input of `JobImportBatch/run`, sent only by `JobImports/importUrls`: a just-submitted batch. */
const jobImportBatchInputSchema = z.object({ userId: z.string(), batch: importBatchSchema });

/** A completed step of a batch run, keyed by the pending step it completes. */
type BatchEvent = { key: string } & (
  | { kind: "job-imported"; index: number; jobId: string }
  | { kind: "job-failed"; index: number; error: string }
  | { kind: "matched" }
);

/**
 * Import batches: fetches and prepares each URL's job, and matches each job against every
 * ready resume the user had when the batch started. Processing resumes require a later import;
 * this batch never waits for them. Expected URL and match failures are independent; a defect
 * stops the batch. Reports progress and the terminal batch status to the user's {@link jobImports}.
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

          // Translate application failures before the generic runner sees them.
          const importFailure = (failure: JobImportStepError): Error => {
            const retryable = isRetryableImportFailure(failure);
            ctx.console.warn("Job import step failed", {
              batchId: batch.id,
              tag: failure._tag,
              retryable,
              ...("operation" in failure ? { operation: failure.operation } : {}),
              ...("code" in failure ? { code: failure.code } : {}),
              ...("status" in failure ? { status: failure.status } : {}),
              ...("statusCode" in failure ? { statusCode: failure.statusCode } : {}),
            });
            const message = jobImportFailureMessages[failure._tag];
            return retryable ? new Error(message) : new restate.TerminalError(message);
          };
          const retry = { maxRetryAttempts: 3, initialRetryInterval: { seconds: 2 } };
          const readyIds = await runRestateEffect(
            ctx,
            "list-ready-resumes",
            listReadyResumeIds(userId).pipe(Effect.mapError(importFailure)),
            retry,
          );

          // Import every URL concurrently; match each job as soon as it is imported.
          const pending = new Map<string, restate.RestatePromise<BatchEvent>>();
          batch.items.forEach(({ url }, index) => {
            const key = `import ${index}`;
            pending.set(
              key,
              runRestateEffect(
                ctx,
                `import ${url}`,
                importJobFromUrl(url).pipe(Effect.mapError(importFailure)),
                retry,
              ).map((jobId, failure): BatchEvent => {
                if (failure !== undefined) {
                  if (
                    !(failure instanceof restate.TerminalError) ||
                    failure.code === 409 ||
                    failure.metadata?.effectDefect === "true"
                  )
                    throw failure;
                  return { key, kind: "job-failed", index, error: failure.message };
                }
                if (jobId === undefined) throw new Error("Job import step returned no job ID");
                return { key, kind: "job-imported", index, jobId };
              }),
            );
          });
          const startedJobIds = new Set<string>();
          while (pending.size > 0) {
            const event = await restate.RestatePromise.race([...pending.values()]);
            pending.delete(event.key);
            if (event.kind === "job-imported") {
              const item = batch.items[event.index];
              if (item) item.job = { status: "ready", jobId: event.jobId };
              // Two URLs may lead to the same job: match it once.
              if (!startedJobIds.has(event.jobId)) {
                startedJobIds.add(event.jobId);
                for (const resumeId of readyIds) {
                  const key = `match ${resumeId} ${event.jobId}`;
                  pending.set(
                    key,
                    runRestateEffect(
                      ctx,
                      key,
                      matchImportedJob(resumeId, event.jobId).pipe(Effect.mapError(importFailure)),
                      retry,
                    ).map((_result, failure): BatchEvent => {
                      if (
                        failure !== undefined &&
                        (!(failure instanceof restate.TerminalError) ||
                          failure.code === 409 ||
                          failure.metadata?.effectDefect === "true")
                      )
                        throw failure;
                      return { key, kind: "matched" };
                    }),
                  );
                }
              }
            } else if (event.kind === "job-failed") {
              const item = batch.items[event.index];
              if (item) item.job = { status: "failed", error: event.error };
            }
            if (event.kind !== "matched") publish();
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
