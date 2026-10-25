/**
 * A job's preparation, as its stored job holds it: the structured job and each job classifier
 * result, each complete or absent. A job is prepared once its structured job is stored; job
 * classifier results do not affect that. Callers compute absent results with
 * {@link computeStructuredJob} and {@link computeJobClassifierResults}, each call its own
 * `JobPreparation` invocation with its own retries, and check preparation with
 * {@link ensureJobPrepared}.
 */
import * as restate from "@restatedev/restate-sdk";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { Effect } from "effect";
import { z } from "zod";

import { type RestateCall, typedHandler, typedService } from "#lib/restate-effect";
import { classify } from "#packages/classify";
import { jobClassifierResultsSchema } from "#packages/classify/schema";
import { db } from "#packages/db";
import { jobs } from "#packages/db/schema";
import { extractStructuredJob } from "#packages/structured-job";
import type { StructuredJob } from "#packages/structured-job/schema";

import {
  type JobPreparation as StoredJobPreparation,
  jobPreparationSchema as storedJobPreparationSchema,
} from "../schema";
import {
  type ComputeResultError,
  type JobStoreError,
  JobNotPrepared,
  type StructureJobError,
  computeResultErrorSchema,
  jobStoreErrorSchema,
  structureJobErrorSchema,
} from "./errors";
import { runImportStep } from "./import-step";
import { jobStoreQuery } from "./store";

/** Classifiers whose results are stored on a job: they read only its Job Markdown. */
type JobClassifierId = keyof z.infer<typeof jobClassifierResultsSchema>;

/** Every job classifier. */
const jobClassifierIds = jobClassifierResultsSchema.keyof().options;

/** A job's preparation results so far; each is complete or absent. */
const jobPreparationSchema = storedJobPreparationSchema.pick({
  structured: true,
  classifierResults: true,
});
type JobPreparation = z.infer<typeof jobPreparationSchema>;

/**
 * Extracts and stores the job's structured job, unless stored; settles once it is stored or
 * could not be computed.
 */
export function computeStructuredJob(
  ctx: restate.Context,
  jobId: string,
): RestateCall<void, StructureJobError> {
  return jobPreparation.client(ctx).structureJob(jobId);
}

/**
 * Computes every absent job classifier result, each its own `JobPreparation` call with its own
 * retries. Settles once every call settled; expected failures are not reported, so a later call
 * computes what is still absent. A defect or cancellation of any call rejects.
 */
export function computeJobClassifierResults(
  ctx: restate.Context,
  jobId: string,
): restate.RestatePromise<void> {
  const preparation = jobPreparation.client(ctx);
  return restate.RestatePromise.all(
    jobClassifierIds.map((classifier) =>
      preparation.classifyJob({ jobId, classifier }).settled(() => undefined),
    ),
  ).map((_, defect) => {
    if (defect !== undefined) throw defect;
  });
}

/** Fails with {@link JobNotPrepared} unless the job is stored with its structured job. */
export const ensureJobPrepared = Effect.fn("JobPreparation.ensureJobPrepared")(function* (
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

const idSchema = z.string().regex(/\S/);

/** Computes a stored job's absent preparation results; called through this module only. */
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

/*
 * Each operation below computes one job preparation result and is one durable step: it reads what
 * is stored, skips work already done, and stores only what is absent. Stored results win over
 * concurrent candidates, so later steps read the stored winners rather than anything computed here.
 */

/** Extracts and stores the job's structured job from its stored Job Markdown, unless stored. */
const structureJob = Effect.fn("JobPreparation.structureJob")(function* (
  jobId: string,
): Effect.fn.Return<void, StructureJobError> {
  const { markdown, structured } = yield* findJobPreparation(jobId);
  if (structured) return;
  yield* saveJobPreparation(jobId, {
    structured: yield* extractStructuredJob(markdown),
    classifierResults: {},
  });
});

/** Computes and stores one job classifier result from the stored Job Markdown, unless stored. */
const classifyJob = Effect.fn("JobPreparation.classifyJob")(function* (
  jobId: string,
  classifier: JobClassifierId,
): Effect.fn.Return<void, ComputeResultError> {
  const { markdown, classifierResults } = yield* findJobPreparation(jobId);
  if (classifierResults[classifier]) return;
  const { classifier: _, ...result } = yield* classify({ classifier, jobMarkdown: markdown });
  yield* saveJobPreparation(jobId, { classifierResults: { [classifier]: result } });
});

/* Persistence of the job's preparation. */

/** A stored job's Job Markdown and its preparation results so far; throws when the job is absent. */
export const findJobPreparation = Effect.fn("JobPreparation.findJobPreparation")(function* (
  jobId: string,
): Effect.fn.Return<JobPreparation & { markdown: string }, JobStoreError> {
  const [row] = yield* jobStoreQuery("findJobPreparation", () =>
    db
      .select({
        markdown: jobs.markdown,
        structured: jobs.structured,
        classifierResults: jobs.classifierResults,
      })
      .from(jobs)
      .where(eq(jobs.id, jobId)),
  );
  if (!row) throw new Error(`Job ${jobId} is not stored`);
  const preparation = jobPreparationSchema.parse({
    structured: row.structured,
    classifierResults: row.classifierResults ?? {},
  });
  return { markdown: row.markdown, ...preparation };
});

/** A stored job with its preparation so far; undefined when the job is not stored. */
export const getJobPreparation = Effect.fn("JobPreparation.getJobPreparation")(function* (
  jobId: string,
): Effect.fn.Return<StoredJobPreparation | undefined, JobStoreError> {
  const [row] = yield* jobStoreQuery("getJobPreparation", () =>
    db
      .select({
        id: jobs.id,
        title: jobs.title,
        company: jobs.company,
        url: jobs.url,
        datePosted: jobs.datePosted,
        structured: jobs.structured,
        classifierResults: jobs.classifierResults,
      })
      .from(jobs)
      .where(eq(jobs.id, jobId)),
  );
  if (!row) return undefined;
  return storedJobPreparationSchema.parse({
    ...row,
    datePosted: row.datePosted.toISOString(),
    classifierResults: row.classifierResults ?? {},
  });
});

/** Whether the job is stored with its structured job: prepared for matching. */
const isJobStructured = Effect.fn("JobPreparation.isJobStructured")(function* (
  jobId: string,
): Effect.fn.Return<boolean, JobStoreError> {
  const rows = yield* jobStoreQuery("isJobStructured", () =>
    db
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.id, jobId), isNotNull(jobs.structured))),
  );
  return rows.length > 0;
});

/**
 * Stores preparation results that are still absent, atomically: a stored structured job and
 * stored classifier results win over these, so concurrent losers must read the stored winners.
 */
const saveJobPreparation = Effect.fn("JobPreparation.saveJobPreparation")(function* (
  jobId: string,
  {
    structured,
    classifierResults,
  }: { structured?: StructuredJob } & Pick<JobPreparation, "classifierResults">,
): Effect.fn.Return<void, JobStoreError> {
  yield* jobStoreQuery("saveJobPreparation", () =>
    db
      .update(jobs)
      .set({
        ...(structured && {
          structured: sql`coalesce(${jobs.structured}, ${JSON.stringify(structured)}::jsonb)`,
        }),
        classifierResults: sql`${JSON.stringify(classifierResults)}::jsonb || coalesce(${jobs.classifierResults}, '{}'::jsonb)`,
      })
      .where(eq(jobs.id, jobId)),
  );
});
