/**
 * Computing a resume's results for a job: the match and each match classifier result, stored on
 * its job list entry, which owns the match status. Callers ask for every absent result of some
 * resumes against a prepared job with {@link computeResumeJobResults}.
 */
import * as restate from "@restatedev/restate-sdk";
import { Clock, Effect, Result } from "effect";
import { z } from "zod";

import { RestateCall, isAttemptEnd, typedHandler, typedService } from "#lib/restate-effect";
import { classify } from "#packages/classify";
import { type CriterionAssessment, matchResumeToJob } from "#packages/matching-core";
import type { StructuredJob } from "#packages/structured-job";

import {
  type ComputeResultError,
  MatchingIncomplete,
  computeResultErrorSchema,
  jobStoreErrorSchema,
} from "./errors";
import { runImportStep } from "./import-step";
import {
  type MatchClassifierId,
  findResumeJobResults,
  markMatchFailed,
  matchClassifierIds,
  startMatch,
  storeClassifierResult,
  storeMatch,
} from "./job-list-entry";
import { findJobPreparation } from "./job-preparation";
import { findReadyResume } from "./store";

/**
 * Computes every absent result of each resume against a job with its structured job: the match
 * and each match classifier result, each its own `JobMatching` call with its own retries. With
 * `recompute` (default false), stored results are computed again and replaced, except for
 * resumes no longer ready. Settles once every call settled; fails with {@link MatchingIncomplete} when
 * any result could not be computed, keeping stored ones. A defect or cancellation of any call dies.
 */
export function computeResumeJobResults(
  ctx: restate.Context,
  {
    jobId,
    resumeIds,
    recompute = false,
  }: { jobId: string; resumeIds: readonly string[]; recompute?: boolean },
): RestateCall<void, MatchingIncomplete> {
  const matching = jobMatching.client(ctx);
  const calls = resumeIds.flatMap((resumeId) => [
    matching.matchResume({ resumeId, jobId, recompute }),
    ...matchClassifierIds.map((classifier) =>
      matching.classifyResumeJob({ resumeId, jobId, classifier, recompute }),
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

/** Computes a resume's absent results for a structured job; called by {@link computeResumeJobResults}. */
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
        input: z.object({ resumeId: idSchema, jobId: idSchema, recompute: z.boolean() }),
        failure: computeResultErrorSchema,
      },
      (ctx, { resumeId, jobId, recompute }) =>
        runImportStep(
          ctx,
          "match-resume",
          matchResume(resumeId, jobId, recompute),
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
    /** Computes and stores one match classifier result, unless stored or `recompute`. */
    classifyResumeJob: typedHandler(
      {
        input: z.object({
          resumeId: idSchema,
          jobId: idSchema,
          classifier: z.enum(matchClassifierIds),
          recompute: z.boolean(),
        }),
        failure: computeResultErrorSchema,
      },
      (ctx, { resumeId, jobId, classifier, recompute }) =>
        runImportStep(
          ctx,
          `classify-${classifier}`,
          classifyResumeJob(resumeId, jobId, classifier, recompute),
          computeResultErrorSchema,
        ).effect,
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
  resumeId: string,
  jobId: string,
  recompute: boolean,
): Effect.fn.Return<void, ComputeResultError> {
  const { structured } = yield* findJobPreparation(jobId);
  if (!structured) return yield* Effect.die(new Error(`Job ${jobId} has no structured job`));
  if (!recompute) {
    const stored = yield* findResumeJobResults(resumeId, jobId);
    if (stored?.match) {
      assertMatchesStructure(stored.match.criterionAssessments, structured.criterions, jobId);
      return;
    }
  }
  const resume = yield* findReadyResume(resumeId);
  if (!resume) return;
  yield* startMatch(resumeId, jobId, { recompute });
  const asOf = new Date(yield* Clock.currentTimeMillis).toISOString().slice(0, 7);
  const criterionAssessments = yield* matchResumeToJob(resume.structured, structured, asOf);
  yield* storeMatch(resumeId, jobId, { asOf, criterionAssessments });
});

/**
 * Computes and stores one match classifier result from the resume's and the job's stored
 * Markdown, unless stored; adds the job to the resume's job list. Skips a resume no longer ready.
 */
const classifyResumeJob = Effect.fn("JobProcessing.classifyResumeJob")(function* (
  resumeId: string,
  jobId: string,
  classifier: MatchClassifierId,
  recompute: boolean,
): Effect.fn.Return<void, ComputeResultError> {
  if (!recompute) {
    const stored = yield* findResumeJobResults(resumeId, jobId);
    if (stored?.classifierResults[classifier]) return;
  }
  const resume = yield* findReadyResume(resumeId);
  if (!resume) return;
  const { markdown } = yield* findJobPreparation(jobId);
  const { classifier: _, ...result } = yield* classify({
    classifier,
    jobMarkdown: markdown,
    resume: resume.markdown,
  });
  yield* storeClassifierResult(resumeId, jobId, classifier, result, { replace: recompute });
});

/** A stored match assesses exactly the structured job's criterions; otherwise a defect. */
function assertMatchesStructure(
  assessments: readonly CriterionAssessment[],
  criterions: StructuredJob["criterions"],
  jobId: string,
): void {
  const assessed = assessments.map(({ criterionId }) => criterionId).join(" ");
  if (assessed !== criterions.map(({ id }) => id).join(" ")) {
    throw new Error(`Stored match for job ${jobId} does not assess its structured job criterions`);
  }
}
