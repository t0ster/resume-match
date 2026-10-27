/**
 * Computing a resume version's results for a job: the match and each match classifier result,
 * persisted by the store, which owns the match status. Callers ask for every absent result of
 * some resume versions against a prepared job with {@link computeResumeJobResults}.
 */
import * as restate from "@restatedev/restate-sdk";
import { Clock, Effect, Result } from "effect";
import { z } from "zod";

import { RestateCall, isAttemptEnd, typedHandler, typedService } from "#lib/restate-effect";
import { classify } from "#packages/classify";
import { databaseFailureSchema } from "#packages/db/effect-database";
import { matchResumeToJob } from "#packages/matching-core";

import { type ComputeResultError, MatchingIncomplete, computeResultErrorSchema } from "./errors";
import { runImportStep } from "./import-step";
import { classifyJobListEntry, matchJobListEntry } from "./job-list-entry";
import { JobProcessingStore, type MatchClassifierId, matchClassifierIds } from "./store";

/**
 * Computes every absent result of each resume version against a job with its structured job: the match
 * and each match classifier result, each its own `JobMatching` call with its own retries. With
 * `recompute` (default false), stored results are computed again and replaced, except for
 * versions no longer ready. Settles once every call settled; fails with {@link MatchingIncomplete} when
 * any result could not be computed, keeping stored ones. A defect or cancellation of any call dies.
 */
export function computeResumeJobResults(
  ctx: restate.Context,
  {
    jobId,
    resumeVersionIds,
    recompute = false,
  }: { jobId: string; resumeVersionIds: readonly string[]; recompute?: boolean },
): RestateCall<void, MatchingIncomplete> {
  const matching = jobMatching.client(ctx);
  const calls = resumeVersionIds.flatMap((resumeVersionId) => [
    matching.matchResume({ resumeVersionId, jobId, recompute }),
    ...matchClassifierIds.map((classifier) =>
      matching.classifyResumeJob({ resumeVersionId, jobId, classifier, recompute }),
    ),
  ]);
  const settled = restate.RestatePromise.all(calls.map((call) => call.settled((result) => result)));
  return new RestateCall(
    settled.map((results, defect) => {
      if (defect !== undefined) throw defect;
      // SAFETY: Restate omits the failure only for a successful promise, with its value.
      const all = results as Array<Result.Result<void, ComputeResultError>>;
      const errors = all.filter(Result.isFailure).map((result) => result.failure);
      return errors.length > 0
        ? Result.fail(new MatchingIncomplete({ failed: errors.length, total: all.length, errors }))
        : Result.succeed(undefined);
    }),
  );
}

const idSchema = z.string().regex(/\S/);

/** Computes a resume version's absent results for a structured job; called by {@link computeResumeJobResults}. */
export const jobMatching = typedService(
  "JobMatching",
  {
    /**
     * Matches a ready resume against the job's structured job and stores it, unless stored or
     * `recompute`. The match is processing meanwhile, and failed when matching ends without
     * storing one.
     */
    matchResume: typedHandler(
      {
        input: z.object({ resumeVersionId: idSchema, jobId: idSchema, recompute: z.boolean() }),
        failure: computeResultErrorSchema,
      },
      Effect.gen(function* () {
        const services = yield* Effect.context<JobProcessingStore>();
        return (ctx, { resumeVersionId, jobId, recompute }) =>
          Effect.gen(function* () {
            const store = yield* JobProcessingStore;
            return yield* runImportStep(
              ctx,
              "match-resume",
              matchResume(resumeVersionId, jobId, recompute),
              computeResultErrorSchema,
              services,
            ).effect.pipe(
              // A declared failure, a defect or cancellation: the match did not complete.
              Effect.catchCause((cause) =>
                isAttemptEnd(cause)
                  ? Effect.failCause(cause)
                  : runImportStep(
                      ctx,
                      "mark-match-failed",
                      store.markMatchFailed(resumeVersionId, jobId),
                      databaseFailureSchema,
                      services,
                    ).effect.pipe(Effect.andThen(Effect.failCause(cause))),
              ),
            );
          }).pipe(Effect.provideContext(services));
      }),
    ),
    /** Computes and stores one match classifier result, unless stored or `recompute`. */
    classifyResumeJob: typedHandler(
      {
        input: z.object({
          resumeVersionId: idSchema,
          jobId: idSchema,
          classifier: z.enum(matchClassifierIds),
          recompute: z.boolean(),
        }),
        failure: computeResultErrorSchema,
      },
      Effect.gen(function* () {
        const services = yield* Effect.context<JobProcessingStore>();
        return (ctx, { resumeVersionId, jobId, classifier, recompute }) =>
          runImportStep(
            ctx,
            `classify-${classifier}`,
            classifyResumeJob(resumeVersionId, jobId, classifier, recompute),
            computeResultErrorSchema,
            services,
          ).effect;
      }),
    ),
  },
  { ingressPrivate: true },
);

/*
 * Each operation below computes one logical result and is one durable step: it reads what is
 * stored, skips work already done, and stores only what is absent. Stored results win over
 * concurrent candidates. With `recompute`, an operation computes its result again and replaces
 * the stored one; a resume no longer ready keeps its stored results.
 */

/**
 * Matches a ready resume against the job's stored structured job as of the current UTC month and
 * stores the match, unless one is stored: a stored match keeps its month. Skips a resume no longer
 * ready, such as a deleted one; the job must have its structured job.
 */
const matchResume = Effect.fn("JobProcessing.matchResume")(function* (
  resumeVersionId: string,
  jobId: string,
  recompute: boolean,
): Effect.fn.Return<void, ComputeResultError, JobProcessingStore> {
  const { structured } = yield* (yield* JobProcessingStore).findJobPreparation(jobId);
  if (!structured) return yield* Effect.die(new Error(`Job ${jobId} has no structured job`));
  yield* matchJobListEntry(resumeVersionId, jobId, {
    structuredJob: structured,
    recompute,
    computeMatch: (resume) =>
      Effect.gen(function* () {
        const asOf = new Date(yield* Clock.currentTimeMillis).toISOString().slice(0, 7);
        const criterionAssessments = yield* matchResumeToJob(resume, structured, asOf);
        return { asOf, criterionAssessments };
      }),
  });
});

/**
 * Computes and stores one match classifier result from the resume's and the job's stored
 * Markdown, unless stored; adds the job to the profile's job list. Skips a version no longer ready.
 */
const classifyResumeJob = Effect.fn("JobProcessing.classifyResumeJob")(function* (
  resumeVersionId: string,
  jobId: string,
  classifier: MatchClassifierId,
  recompute: boolean,
): Effect.fn.Return<void, ComputeResultError, JobProcessingStore> {
  yield* classifyJobListEntry(resumeVersionId, jobId, {
    classifier,
    recompute,
    computeResult: (resumeMarkdown) =>
      Effect.gen(function* () {
        const { markdown } = yield* (yield* JobProcessingStore).findJobPreparation(jobId);
        const { classifier: _, ...result } = yield* classify({
          classifier,
          jobMarkdown: markdown,
          resume: resumeMarkdown,
        });
        return result;
      }),
  });
});
