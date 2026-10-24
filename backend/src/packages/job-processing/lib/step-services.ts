import { Effect } from "effect";
import { z } from "zod";

import { typedHandler, typedService, isAttemptEnd } from "#lib/restate-effect";

import {
  computeResultErrorSchema,
  findJobErrorSchema,
  jobStoreErrorSchema,
  structureJobErrorSchema,
} from "./errors";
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
export const jobFetching = typedService(
  "JobFetching",
  {
    /** The ID of the job at the URL; fetches and stores the job only when it is not stored. */
    findOrFetchJob: typedHandler(
      { input: z.url({ protocol: /^https?$/ }), failure: findJobErrorSchema },
      (ctx, url) =>
        runImportStep(ctx, "find-or-fetch-job", findOrFetchJob(url), findJobErrorSchema).effect,
    ),
  },
  { ingressPrivate: true },
);

/** Computes a stored job's absent preparation results; called only by `JobImportBatch`. */
export const jobPreparation = typedService(
  "JobPreparation",
  {
    /** Extracts and stores the job's structured job, unless stored. */
    structureJob: typedHandler(
      { input: idSchema, failure: structureJobErrorSchema },
      (ctx, jobId) =>
        runImportStep(ctx, "structure-job", structureJob(jobId), structureJobErrorSchema).effect,
    ),
    /** Computes and stores one job classifier result, unless stored. */
    classifyJob: typedHandler(
      {
        input: z.object({ jobId: idSchema, classifier: z.enum(jobClassifierIds) }),
        failure: computeResultErrorSchema,
      },
      (ctx, { jobId, classifier }) =>
        runImportStep(
          ctx,
          `classify-${classifier}`,
          classifyJob(jobId, classifier),
          computeResultErrorSchema,
        ).effect,
    ),
  },
  { ingressPrivate: true },
);

/**
 * Computes a resume's absent results for a structured job; called by `JobImportBatch` and
 * `UserJobMatching`.
 */
export const jobMatching = typedService(
  "JobMatching",
  {
    /**
     * Matches a ready resume against the job's structured job and stores it, unless stored. The
     * match is processing meanwhile, and failed when matching ends without storing one.
     */
    matchResume: typedHandler(
      {
        input: z.object({ resumeId: idSchema, jobId: idSchema }),
        failure: computeResultErrorSchema,
      },
      (ctx, { resumeId, jobId }) =>
        runImportStep(
          ctx,
          "match-resume",
          matchResume(resumeId, jobId),
          computeResultErrorSchema,
        ).effect.pipe(
          // A declared failure, a defect or cancellation: the match did not complete.
          Effect.catchCause((cause) =>
            isAttemptEnd(cause)
              ? Effect.failCause(cause)
              : runImportStep(
                  ctx,
                  "mark-match-failed",
                  markMatchFailed(resumeId, jobId),
                  jobStoreErrorSchema,
                ).effect.pipe(Effect.andThen(Effect.failCause(cause))),
          ),
        ),
    ),
    /** Computes and stores one match classifier result, unless stored. */
    classifyResumeJob: typedHandler(
      {
        input: z.object({
          resumeId: idSchema,
          jobId: idSchema,
          classifier: z.enum(matchClassifierIds),
        }),
        failure: computeResultErrorSchema,
      },
      (ctx, { resumeId, jobId, classifier }) =>
        runImportStep(
          ctx,
          `classify-${classifier}`,
          classifyResumeJob(resumeId, jobId, classifier),
          computeResultErrorSchema,
        ).effect,
    ),
  },
  { ingressPrivate: true },
);
