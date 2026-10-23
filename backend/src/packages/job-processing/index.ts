/**
 * Job processing: stored jobs, and URL imports that fetch, prepare and match jobs against the
 * user's ready resumes.
 *
 * Imports run on Restate: {@link jobImports}, keyed by user ID, holds the user's import batches
 * and starts {@link jobImportBatch} for each; the batch reports its progress back to the user's
 * object. A completed batch is removed {@link completedBatchRetention} after completion.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";
import { z } from "zod";

import { importJobFromUrl, matchImportedJob } from "./lib/job-import";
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

/** A completed batch stays listed, and its batch ID deduplicated, this long. */
const completedBatchRetention = { days: 1 };

/** Attempts of one URL import or one match before it is reported failed. */
const stepRetry = { maxRetryAttempts: 3, initialRetryInterval: { seconds: 2 } };

/** Input of `JobImportBatch/run`, sent only by `JobImports/importUrls`: a just-submitted batch. */
const jobImportBatchInputSchema = z.object({ userId: z.string(), batch: importBatchSchema });

/** User-facing reason a URL failed to import; other failures stay in Restate's logs. */
function importFailureMessage(failure: unknown): string {
  const message = failure instanceof Error ? failure.message : "";
  if (message.includes("Unsupported job site")) return "Unsupported job site";
  if (message.includes("has no valid listing ID")) return "Not a job page URL";
  if (message.includes("page request failed")) return "Job page could not be fetched";
  return "Job import failed";
}

/** A completed step of a batch run, keyed by the pending step it completes. */
type BatchEvent = { key: string } & (
  | { kind: "job-imported"; index: number; jobId: string }
  | { kind: "job-failed"; index: number; error: string }
  | { kind: "matched" }
);

/** Waits for a match attempt to finish, including exhausted retries. */
function matchPair(
  ctx: restate.Context,
  resumeId: string,
  jobId: string,
): restate.RestatePromise<void> {
  return ctx
    .run(`match ${resumeId} ${jobId}`, () => matchImportedJob(resumeId, jobId), stepRetry)
    .map(() => undefined);
}

/**
 * Import batches: fetches and prepares each URL's job, and matches each job against every
 * ready resume the user had when the batch started. Processing resumes require a later import;
 * this batch never waits for them. URLs and matches fail independently. Reports job progress
 * and batch completion to the user's {@link jobImports}.
 */
export const jobImportBatch = restate.service({
  name: "JobImportBatch",
  handlers: {
    /** Imports the batch's URLs and matches the resumes that are ready. */
    run: restate.handlers.handler(
      { input: restate.serde.schema(jobImportBatchInputSchema) },
      async (ctx: restate.Context, { userId, batch }): Promise<void> => {
        const publish = () => ctx.objectSendClient(jobImports, userId).saveProgress(batch);

        const readyIds = await ctx.run("list-ready-resumes", () => listReadyResumeIds(userId));

        // Import every URL concurrently; match each job as soon as it is imported.
        const pending = new Map<string, restate.RestatePromise<BatchEvent>>();
        batch.items.forEach(({ url }, index) => {
          const key = `import ${index}`;
          pending.set(
            key,
            ctx
              .run(`import ${url}`, () => importJobFromUrl(url), stepRetry)
              .map((jobId, failure): BatchEvent =>
                failure || jobId === undefined
                  ? { key, kind: "job-failed", index, error: importFailureMessage(failure) }
                  : { key, kind: "job-imported", index, jobId },
              ),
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
                  matchPair(ctx, resumeId, event.jobId).map((): BatchEvent => ({
                    key,
                    kind: "matched",
                  })),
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
    /** The user's batches, newest submission first, running and recently completed. */
    listImports: restate.handlers.object.shared(
      async (ctx: restate.ObjectSharedContext): Promise<ImportBatch[]> =>
        listImportsOutputSchema.parse((await ctx.get("batches")) ?? []),
    ),
    /**
     * Replaces a batch's progress; sent only by {@link jobImportBatch}, in order. A completed
     * batch is removed after {@link completedBatchRetention}.
     */
    saveProgress: restate.handlers.object.exclusive(
      { input: restate.serde.schema(importBatchSchema), ingressPrivate: true },
      async (ctx: restate.ObjectContext, progress): Promise<void> => {
        const batches = listImportsOutputSchema.parse((await ctx.get("batches")) ?? []);
        ctx.set(
          "batches",
          batches.map((batch) => (batch.id === progress.id ? progress : batch)),
        );
        if (progress.status === "completed") {
          ctx
            .objectSendClient(jobImports, ctx.key)
            .removeBatch(progress.id, restate.rpc.sendOpts({ delay: completedBatchRetention }));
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
export async function listLatestJobs(): Promise<JobSummary[]> {
  return listStoredLatestJobs();
}
