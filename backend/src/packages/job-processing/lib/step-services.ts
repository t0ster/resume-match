import { z } from "zod";

import { typedHandler, typedService } from "#lib/restate-effect";

import { computeResultErrorSchema, findJobErrorSchema, structureJobErrorSchema } from "./errors";
import { runImportStep } from "./import-step";
import { classifyJob, findOrFetchJob, structureJob } from "./job-import";
import { jobClassifierIds } from "./store";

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
