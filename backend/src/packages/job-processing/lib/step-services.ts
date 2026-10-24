import * as restate from "@restatedev/restate-sdk";
import { z } from "zod";

import { runImportStep } from "./import-step";
import {
  classifyJob,
  classifyResumeJob,
  findOrFetchJob,
  matchResume,
  structureJob,
} from "./job-import";
import { jobClassifierIds, markMatchFailed, matchClassifierIds } from "./store";

const idSchema = z.string().regex(/\S/);

/** Finds stored jobs by URL and fetches absent ones; called only by `JobImportBatch`. */
export const jobFetching = restate.service({
  name: "JobFetching",
  handlers: {
    /** The ID of the job at the URL; fetches and stores the job only when it is not stored. */
    findOrFetchJob: restate.handlers.handler(
      { input: restate.serde.schema(z.url({ protocol: /^https?$/ })) },
      async (ctx: restate.Context, url): Promise<string> =>
        runImportStep(ctx, "find-or-fetch-job", findOrFetchJob(url)),
    ),
  },
  options: { ingressPrivate: true },
});

/** Computes a stored job's absent preparation results; called only by `JobImportBatch`. */
export const jobPreparation = restate.service({
  name: "JobPreparation",
  handlers: {
    /** Extracts and stores the job's structured job, unless stored. */
    structureJob: restate.handlers.handler(
      { input: restate.serde.schema(idSchema) },
      async (ctx: restate.Context, jobId): Promise<void> =>
        runImportStep(ctx, "structure-job", structureJob(jobId)),
    ),
    /** Computes and stores one job classifier result, unless stored. */
    classifyJob: restate.handlers.handler(
      {
        input: restate.serde.schema(
          z.object({ jobId: idSchema, classifier: z.enum(jobClassifierIds) }),
        ),
      },
      async (ctx: restate.Context, { jobId, classifier }): Promise<void> =>
        runImportStep(ctx, `classify-${classifier}`, classifyJob(jobId, classifier)),
    ),
  },
  options: { ingressPrivate: true },
});

/** Computes a resume's absent results for a structured job; called only by `JobImportBatch`. */
export const jobMatching = restate.service({
  name: "JobMatching",
  handlers: {
    /**
     * Matches a ready resume against the job's structured job and stores it, unless stored. The
     * match is processing meanwhile, and failed when matching ends without storing one.
     */
    matchResume: restate.handlers.handler(
      { input: restate.serde.schema(z.object({ resumeId: idSchema, jobId: idSchema })) },
      async (ctx: restate.Context, { resumeId, jobId }): Promise<void> => {
        try {
          await runImportStep(ctx, "match-resume", matchResume(resumeId, jobId));
        } catch (failure) {
          // Retries exhausted, a defect or cancellation: the match did not complete.
          if (!(failure instanceof restate.TerminalError)) throw failure;
          await runImportStep(ctx, "mark-match-failed", markMatchFailed(resumeId, jobId));
          throw failure;
        }
      },
    ),
    /** Computes and stores one match classifier result, unless stored. */
    classifyResumeJob: restate.handlers.handler(
      {
        input: restate.serde.schema(
          z.object({
            resumeId: idSchema,
            jobId: idSchema,
            classifier: z.enum(matchClassifierIds),
          }),
        ),
      },
      async (ctx: restate.Context, { resumeId, jobId, classifier }): Promise<void> =>
        runImportStep(
          ctx,
          `classify-${classifier}`,
          classifyResumeJob(resumeId, jobId, classifier),
        ),
    ),
  },
  options: { ingressPrivate: true },
});
