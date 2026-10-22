/**
 * Job processing: stored jobs, and URL imports that fetch, prepare and match jobs against every
 * resume of the user.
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
import {
  findResumeReadiness,
  listActiveResumeIds,
  listLatestJobs as listStoredLatestJobs,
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

/** A completed batch stays listed, and its batch ID deduplicated, this long. */
const completedBatchRetention = { days: 1 };

/** Attempts of one URL import or one match before it is reported failed. */
const stepRetry = { maxRetryAttempts: 3, initialRetryInterval: { seconds: 2 } };

/** First and longest waits between readiness checks of resumes that are still processing. */
const resumeWaitSeconds = { first: 5, max: 300 };

/** Private batch state; per-resume matching progress never leaves the listing boundary. */
const importBatchStateSchema = importBatchSchema.extend({
  items: z.array(
    importBatchSchema.shape.items.element.extend({
      matches: z.array(
        z.object({
          resumeId: z.string().regex(/\S/),
          status: z.enum(["pending", "ready", "failed"]),
        }),
      ),
    }),
  ),
});
type ImportBatchState = z.infer<typeof importBatchStateSchema>;

/** A user's batches, newest submission first; the `JobImports` object's only state. */
const batchesSchema = z.array(importBatchStateSchema);

/** Input of `JobImportBatch/run`, sent only by `JobImports/importUrls`: a just-submitted batch. */
const jobImportBatchInputSchema = z.object({ userId: z.string(), batch: importBatchStateSchema });

/** User-facing reason a URL failed to import; other failures stay in Restate's logs. */
function importFailureMessage(failure: unknown): string {
  const message = failure instanceof Error ? failure.message : "";
  if (message.includes("Unsupported job site")) return "Unsupported job site";
  if (message.includes("has no valid listing ID")) return "Not a job page URL";
  if (message.includes("page request failed")) return "Job page could not be fetched";
  return "Job import failed";
}

/** Outcome of one resume–job match in a batch; a deleted resume drops out of the batch. */
type MatchOutcome = "ready" | "failed" | "deleted";

/** Input of `JobImportBatch/checkResumes`: the batch so far and the wait before this check. */
const checkResumesInputSchema = jobImportBatchInputSchema.extend({ waitSeconds: z.number() });

/** A completed step of a batch run, keyed by the pending step it completes. */
type BatchEvent = { key: string } & (
  | { kind: "job-imported"; index: number; jobId: string }
  | { kind: "job-failed"; index: number; error: string }
  | { kind: "matched"; resumeId: string; jobId: string; outcome: MatchOutcome }
);

/** Matches one resume against one job; resolves with the outcome, failures included. */
function matchPair(
  ctx: restate.Context,
  resumeId: string,
  jobId: string,
): restate.RestatePromise<MatchOutcome> {
  return ctx
    .run(`match ${resumeId} ${jobId}`, () => matchImportedJob(resumeId, jobId), stepRetry)
    .map((outcome, failure) =>
      failure ? "failed" : outcome === "resume-deleted" ? "deleted" : "ready",
    );
}

/** Records a match outcome; a deleted resume is dropped from every job of the batch. */
function setMatchOutcome(
  batch: ImportBatchState,
  resumeId: string,
  jobId: string,
  outcome: MatchOutcome,
): void {
  if (outcome === "deleted") return dropResume(batch, resumeId);
  for (const item of batch.items) {
    if (item.job.status !== "ready" || item.job.jobId !== jobId) continue;
    item.matches = item.matches.map((match) =>
      match.resumeId === resumeId ? { ...match, status: outcome } : match,
    );
  }
}

/** Drops a resume deleted since the batch started from every job of the batch. */
function dropResume(batch: ImportBatchState, resumeId: string): void {
  for (const item of batch.items) {
    item.matches = item.matches.filter((match) => match.resumeId !== resumeId);
  }
}

/** Resume IDs with a pending match against an imported job: they were still processing. */
function waitingResumeIds(batch: ImportBatchState): string[] {
  const ids = batch.items.flatMap((item) =>
    item.job.status === "ready"
      ? item.matches.filter((match) => match.status === "pending").map((match) => match.resumeId)
      : [],
  );
  return [...new Set(ids)];
}

/**
 * Ends a run of the batch: schedules the next readiness check while resumes are still
 * processing, or marks the batch completed. Waiting is a delayed message, not a sleeping run.
 */
function finishRun(
  ctx: restate.Context,
  userId: string,
  batch: ImportBatchState,
  waitSeconds: number,
): void {
  if (waitingResumeIds(batch).length > 0) {
    ctx
      .serviceSendClient(jobImportBatch)
      .checkResumes(
        { userId, batch, waitSeconds },
        restate.rpc.sendOpts({ delay: { seconds: waitSeconds } }),
      );
    return;
  }
  batch.status = "completed";
  ctx.objectSendClient(jobImports, userId).saveProgress(batch);
}

/**
 * Import batches: fetches and prepares each URL's job, and matches each job against every
 * resume the user had when the batch started. Resumes still processing are checked again later,
 * from 5 seconds up to every 5 minutes, indefinitely; resumes deleted meanwhile drop out. Every
 * run is short: waiting is a delayed `checkResumes` message. URLs and matches progress and fail
 * independently. Reports every change to the user's {@link jobImports}.
 */
export const jobImportBatch = restate.service({
  name: "JobImportBatch",
  handlers: {
    /** Imports the batch's URLs and matches the resumes that are ready. */
    run: restate.handlers.handler(
      { input: restate.serde.schema(jobImportBatchInputSchema) },
      async (ctx: restate.Context, { userId, batch }): Promise<void> => {
        const publish = () => ctx.objectSendClient(jobImports, userId).saveProgress(batch);

        // The user's resumes now, including those still processing.
        const resumeIds = await ctx.run("list-active-resumes", () => listActiveResumeIds(userId));
        const readiness = await ctx.run("find-resume-readiness", () =>
          findResumeReadiness(resumeIds),
        );
        const listedIds = resumeIds.filter((id) => readiness[id] !== "deleted");
        const readyIds = listedIds.filter((id) => readiness[id] === "ready");
        for (const item of batch.items) {
          item.matches = listedIds.map((resumeId) => ({ resumeId, status: "pending" }));
        }
        publish();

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
                  matchPair(ctx, resumeId, event.jobId).map((outcome): BatchEvent => ({
                    key,
                    kind: "matched",
                    resumeId,
                    jobId: event.jobId,
                    outcome: outcome ?? "failed",
                  })),
                );
              }
            }
          } else if (event.kind === "job-failed") {
            const item = batch.items[event.index];
            if (item) item.job = { status: "failed", error: event.error };
            if (item) item.matches = [];
          } else {
            setMatchOutcome(batch, event.resumeId, event.jobId, event.outcome);
          }
          publish();
        }

        finishRun(ctx, userId, batch, resumeWaitSeconds.first);
      },
    ),
    /** Matches waiting resumes that have become ready; sent only by this service, delayed. */
    checkResumes: restate.handlers.handler(
      { input: restate.serde.schema(checkResumesInputSchema), ingressPrivate: true },
      async (ctx: restate.Context, { userId, batch, waitSeconds }): Promise<void> => {
        const waiting = waitingResumeIds(batch);
        const readiness = await ctx.run("find-resume-readiness", () =>
          findResumeReadiness(waiting),
        );
        for (const resumeId of waiting) {
          if (readiness[resumeId] === "deleted") dropResume(batch, resumeId);
        }
        const jobIds = [
          ...new Set(batch.items.flatMap(({ job }) => (job.status === "ready" ? [job.jobId] : []))),
        ];
        const pairs = waiting
          .filter((resumeId) => readiness[resumeId] === "ready")
          .flatMap((resumeId) => jobIds.map((jobId) => ({ resumeId, jobId })));
        const outcomes = await restate.RestatePromise.all(
          pairs.map(({ resumeId, jobId }) => matchPair(ctx, resumeId, jobId)),
        );
        pairs.forEach(({ resumeId, jobId }, index) =>
          setMatchOutcome(batch, resumeId, jobId, outcomes[index] ?? "failed"),
        );
        ctx.objectSendClient(jobImports, userId).saveProgress(batch);

        finishRun(ctx, userId, batch, Math.min(waitSeconds * 2, resumeWaitSeconds.max));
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
        const batches = batchesSchema.parse((await ctx.get("batches")) ?? []);
        if (batches.some((batch) => batch.id === batchId)) return { batchId };
        const batch: ImportBatchState = {
          id: batchId,
          submittedAt: new Date(await ctx.date.now()).toISOString(),
          status: "running",
          items: [...new Set(urls)].map((url) => ({
            url,
            job: { status: "pending" },
            matches: [],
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
      { input: restate.serde.schema(importBatchStateSchema), ingressPrivate: true },
      async (ctx: restate.ObjectContext, progress): Promise<void> => {
        const batches = batchesSchema.parse((await ctx.get("batches")) ?? []);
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
        const batches = batchesSchema.parse((await ctx.get("batches")) ?? []);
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
