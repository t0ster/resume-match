/**
 * Implements job analysis's Restate contracts; {@link JobAnalysisRestateHandlers} registers them
 * with the Restate endpoint.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Result, Schema } from "effect";

import { isRetryableModelError, type ModelError, modelErrorSchema } from "#lib/llm";
import { jobClassifierIdSchema } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import { Postings } from "#packages/postings/service";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";
import { StructuredJob } from "#packages/structured-job/service";

import { classifyJob, structureJob } from "./lib/job-analysis";
import { JobAnalysisStore } from "./lib/store";
import {
  JobAnalysis,
  JobAnalysisBackfill,
  JobPreparation,
  type StructureJobError,
  structureJobError,
} from "./restate";
import { type JobAnalysisChanged, jobAnalysisChangedSchema } from "./schema";
import { JobAnalysisChangedListener } from "./service";

const jobPreparation = Restate.client(JobPreparation);
const jobAnalysis = Restate.client(JobAnalysis);

/** Whether a stored analysis has its structured job and every job classifier result. */
const isComplete = (analysis: JobAnalysisChanged | undefined) =>
  analysis?.structured != null &&
  jobClassifierIdSchema.literals.every((classifier) => analysis.classifiers[classifier]);

/** The `JobAnalysis` key: the job ID; a key that is not one is a defect. */
const currentJobId = Restate.key.pipe(
  Effect.flatMap(Schema.decodeEffect(jobIdSchema)),
  Effect.orDie,
);

/**
 * `JobPreparation` and backfill: no `runRetry` and no step `retry`, so a failed `Restate.run`
 * attempt never gives up and journals no terminal completion: a defect (database, network) fails
 * the attempt, Restate retries the invocation with backoff, then pauses it (default `onDefect`);
 * resuming re-runs the step, and the awaiting `JobAnalysis` call continues once the child ends.
 */
const handlerOptions = {
  retryPolicy: {
    maxAttempts: 10,
    initialInterval: "2 seconds",
    maxInterval: "1 minute",
    exponentiationFactor: 2,
  },
} as const;

/** Attempts of a step that fails with a retryable declared (model) failure. */
const declaredAttempts = 3;

/**
 * Runs `action` as journaled steps, re-running it after a retryable declared failure up to
 * {@link declaredAttempts} times with a durable backoff; the attempt count comes from the
 * journaled results, so replays never reset it. The last declared failure is the result.
 * Defects are not handled here: without a step retry policy they fail the attempt, and the
 * invocation retries, then pauses.
 */
const runWithDeclaredRetries = <
  S extends Schema.Codec<any, any>,
  E extends Schema.Codec<any, any>,
  R,
>(
  name: string,
  action: Effect.Effect<S["Type"], E["Type"], R>,
  options: { readonly success: S; readonly error: E },
  isRetryable: (error: E["Type"]) => boolean,
) =>
  Effect.gen(function* () {
    for (let attempt = 1; ; attempt++) {
      const step = Restate.run(
        attempt === 1 ? name : `${name}-attempt-${attempt}`,
        action as never,
        options,
      ) as Restate.Durable<S["Type"], E["Type"], R | Restate.Invocation>;
      const result = yield* Restate.result(step);
      if (Result.isSuccess(result)) return result.success;
      if (attempt >= declaredAttempts || !isRetryable(result.failure)) {
        return yield* Effect.fail(result.failure);
      }
      yield* Restate.sleep(`${2 ** attempt} seconds`);
    }
  });

/** Jobs or analyses read per journaled step by the backfills. */
const backfillBatchSize = 100;

/** Whether another structuring attempt may succeed: a fresh extraction may quote correctly. */
const isRetryableStructureJobError = (error: StructureJobError) =>
  error._tag === "StructuredJobEvidenceNotFound" || isRetryableModelError(error);

/**
 * After an analysis write step (or one that skipped its write): reads the job's persisted analysis
 * in a separate journaled step, then sends it to the listener outside the step, so the send is
 * journaled once.
 */
const notifyJobAnalysisChanged = (jobId: JobId) =>
  Effect.gen(function* () {
    const store = yield* JobAnalysisStore.Service;
    const analysis = yield* Restate.run(
      "read-job-analysis-snapshot",
      Effect.flatMap(store.getJobAnalysis(jobId), (analysis) =>
        analysis
          ? Effect.succeed(analysis)
          : Effect.die(new Error(`Job ${jobId} has no stored analysis`)),
      ),
      { success: jobAnalysisChangedSchema, error: Schema.Never },
    );
    yield* (yield* JobAnalysisChangedListener).jobAnalysisChanged(analysis);
  });

const jobPreparationHandlers = JobPreparation.toLayer(
  {
    structureJob: (jobId) =>
      runWithDeclaredRetries(
        "structure-job",
        structureJob(jobId),
        { success: Schema.Void, error: structureJobError },
        isRetryableStructureJobError,
      ).pipe(Effect.andThen(notifyJobAnalysisChanged(jobId))),
    classifyJob: ({ jobId, classifier }) =>
      runWithDeclaredRetries(
        `classify-${classifier}`,
        classifyJob(jobId, classifier),
        { success: Schema.Void, error: modelErrorSchema },
        (error: ModelError) => isRetryableModelError(error),
      ).pipe(Effect.andThen(notifyJobAnalysisChanged(jobId))),
  },
  handlerOptions,
);

const jobAnalysisHandlers = JobAnalysis.toLayer(
  {
    analyze: () =>
      Effect.gen(function* () {
        const jobId = yield* currentJobId;
        const store = yield* JobAnalysisStore.Service;
        const stored = yield* Restate.run("read-job-analysis", store.getJobAnalysis(jobId), {
          success: Schema.UndefinedOr(jobAnalysisChangedSchema),
          error: Schema.Never,
        });
        // Independent calls: structuring and each classifier never wait for or fail each other.
        const calls = [
          ...(stored?.structured ? [] : [jobPreparation.structureJob(jobId)]),
          ...jobClassifierIdSchema.literals
            .filter((classifier) => !stored?.classifiers[classifier])
            .map((classifier) => jobPreparation.classifyJob({ jobId, classifier })),
        ].map((call) => Restate.result(call).pipe(Restate.asVoid));
        if (calls.length > 0) yield* Restate.all(calls);
      }),
  },
  /*
   * A dropped request would leave the job unanalyzed until the next import or backfill, so never fail
   * for good: retry without an attempt limit, backing off to one minute; a persistent defect
   * retries, then pauses. Failed analysis steps are expected failures here: their results stay
   * absent.
   */
  {
    runRetry: { initialInterval: "1 second", maxInterval: "1 minute", exponentiationFactor: 2 },
    retryPolicy: { initialInterval: "1 second", maxInterval: "1 minute", exponentiationFactor: 2 },
  },
);

const jobAnalysisBackfillHandlers = JobAnalysisBackfill.toLayer(
  {
    analyzeMissing: ({ limit, afterJobId, dryRun }) =>
      Effect.gen(function* () {
        const postings = yield* Postings.Service;
        const store = yield* JobAnalysisStore.Service;
        let after: JobId | null = afterJobId ?? null;
        const missing: Array<{ jobId: JobId; structured: boolean; classifiers: number }> = [];
        for (let batch = 0; missing.length < limit; batch++) {
          const jobIds: ReadonlyArray<JobId> = yield* Restate.run(
            `read-job-ids-${batch}`,
            postings.listJobIds(after, backfillBatchSize),
            { success: Schema.Array(jobIdSchema), error: Schema.Never },
          );
          const incomplete = yield* Restate.run(
            `find-incomplete-${batch}`,
            Effect.map(store.findJobAnalyses(jobIds), (analyses) => {
              const byJob = new Map(analyses.map((analysis) => [analysis.jobId, analysis]));
              return jobIds.flatMap((jobId) => {
                const analysis = byJob.get(jobId);
                if (isComplete(analysis)) return [];
                const classifiers = jobClassifierIdSchema.literals.filter(
                  (classifier) => !analysis?.classifiers[classifier],
                ).length;
                return [{ jobId, structured: analysis?.structured == null, classifiers }];
              });
            }),
            {
              success: Schema.Array(
                Schema.Struct({
                  jobId: jobIdSchema,
                  structured: Schema.Boolean,
                  classifiers: Schema.Number,
                }),
              ),
              error: Schema.Never,
            },
          );
          missing.push(...incomplete.slice(0, limit - missing.length));
          const last = jobIds.at(-1);
          if (missing.length >= limit) {
            after = missing.at(-1)!.jobId;
            break;
          }
          if (!last || jobIds.length < backfillBatchSize) {
            after = null;
            break;
          }
          after = last;
        }
        if (!dryRun) {
          for (const { jobId } of missing) {
            yield* jobAnalysis.key(jobId).analyze(undefined, { discard: true });
          }
        }
        return {
          jobs: missing.length,
          missingStructured: missing.filter((job) => job.structured).length,
          missingClassifierResults: missing.reduce((sum, job) => sum + job.classifiers, 0),
          next: after,
        };
      }),
    backfillJobAnalysisChanges: () =>
      Effect.gen(function* () {
        const store = yield* JobAnalysisStore.Service;
        const listener = yield* JobAnalysisChangedListener;
        let afterJobId: JobId | null = null;
        let jobs = 0;
        for (let batch = 0; ; batch++) {
          const analyses: ReadonlyArray<JobAnalysisChanged> = yield* Restate.run(
            `read-job-analyses-${batch}`,
            store.listJobAnalyses(afterJobId, backfillBatchSize),
            { success: Schema.Array(jobAnalysisChangedSchema), error: Schema.Never },
          );
          for (const analysis of analyses) yield* listener.jobAnalysisChanged(analysis);
          jobs += analyses.length;
          const last = analyses.at(-1);
          if (!last || analyses.length < backfillBatchSize) return { jobs };
          afterJobId = last.jobId;
        }
      }),
  },
  handlerOptions,
);

/** Job analysis's Restate handlers, with their dependencies. */
export const JobAnalysisRestateHandlers = Layer.mergeAll(
  jobPreparationHandlers,
  jobAnalysisHandlers,
  jobAnalysisBackfillHandlers,
).pipe(
  Layer.provide([JobAnalysisStore.layer, Postings.layer, StructuredJob.layer, Classify.layer]),
);
