/**
 * A resume's results for a job, as its job list entry holds them: the match, each match
 * classifier result, and the match status (processing from when matching starts, ready once the
 * match is stored, failed when matching ends without one). Callers ask for every absent result of
 * some resumes against a prepared job with {@link computeResumeJobResults}.
 */
import * as restate from "@restatedev/restate-sdk";
import { and, eq, sql } from "drizzle-orm";
import { Clock, Effect, Result } from "effect";
import { z } from "zod";

import { yearMonthSchema } from "#lib/dates";
import { RestateCall, isAttemptEnd, typedHandler, typedService } from "#lib/restate-effect";
import { classify } from "#packages/classify";
import { classifierResultsSchema } from "#packages/classify/schema";
import { db } from "#packages/db";
import { resumeJobs } from "#packages/db/schema";
import { type CriterionAssessment, matchResumeToJob } from "#packages/matching-core";
import { criterionAssessmentSchema } from "#packages/matching-core/schema";
import type { StructuredJob } from "#packages/structured-job";

import {
  type ComputeResultError,
  type JobStoreError,
  MatchingIncomplete,
  computeResultErrorSchema,
  jobStoreErrorSchema,
} from "./errors";
import { runImportStep } from "./import-step";
import { findJobPreparation } from "./job-preparation";
import { findReadyResume, jobStoreQuery } from "./store";

/** A match: criterion assessments with the month they are as of; stored whole or absent. */
const matchSchema = z.object({
  asOf: yearMonthSchema,
  criterionAssessments: criterionAssessmentSchema.array(),
});
type Match = z.infer<typeof matchSchema>;

/** Match classifier results; each is its own result and absent until computed. */
const matchClassifierResultsSchema = classifierResultsSchema.pick({
  "cv-relevance": true,
  "seniority-fit": true,
});
type MatchClassifierResults = z.infer<typeof matchClassifierResultsSchema>;

/** Classifiers whose results are stored on a resume's job list entry: they read both Markdowns. */
type MatchClassifierId = keyof MatchClassifierResults;

/** Every match classifier. */
const matchClassifierIds = matchClassifierResultsSchema.keyof().options;

/**
 * Computes every absent result of each resume against a job with its structured job: the match
 * and each match classifier result, each its own `JobMatching` call with its own retries. With
 * `recompute` (default false), stored results are cleared and computed again; the last
 * computation wins. Settles once every call settled; fails with {@link MatchingIncomplete} when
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
                  setMatchStatusUnlessMatched("markMatchFailed", resumeId, jobId, "failed"),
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
 * concurrent candidates. With `recompute`, an operation first clears its stored result.
 */

/**
 * Matches a ready resume against the job's stored structured job as of the current UTC month and
 * stores the match, unless one is stored: a stored match keeps its month. Adds the job to the
 * resume's job list as processing before matching. Skips a resume no longer ready, such as a
 * deleted one; the job must have its structured job. `recompute` clears a stored match first.
 */
const matchResume = Effect.fn("JobProcessing.matchResume")(function* (
  resumeId: string,
  jobId: string,
  recompute: boolean,
): Effect.fn.Return<void, ComputeResultError> {
  if (recompute) yield* clearMatch(resumeId, jobId);
  const { structured } = yield* findJobPreparation(jobId);
  if (!structured) return yield* Effect.die(new Error(`Job ${jobId} has no structured job`));
  const stored = yield* findResumeJobResults(resumeId, jobId);
  if (stored?.match) {
    assertMatchesStructure(stored.match.criterionAssessments, structured.criterions, jobId);
    return;
  }
  const resume = yield* findReadyResume(resumeId);
  if (!resume) return;
  yield* setMatchStatusUnlessMatched("startMatch", resumeId, jobId, "processing");
  const asOf = new Date(yield* Clock.currentTimeMillis).toISOString().slice(0, 7);
  const criterionAssessments = yield* matchResumeToJob(resume.structured, structured, asOf);
  yield* saveResumeJobResults(resumeId, jobId, {
    match: { asOf, criterionAssessments },
    classifierResults: {},
  });
});

/**
 * Computes and stores one match classifier result from the resume's and the job's stored
 * Markdown, unless stored; adds the job to the resume's job list. Skips a resume no longer ready.
 * `recompute` clears a stored result first.
 */
const classifyResumeJob = Effect.fn("JobProcessing.classifyResumeJob")(function* (
  resumeId: string,
  jobId: string,
  classifier: MatchClassifierId,
  recompute: boolean,
): Effect.fn.Return<void, ComputeResultError> {
  if (recompute) yield* clearClassifierResult(resumeId, jobId, classifier);
  const stored = yield* findResumeJobResults(resumeId, jobId);
  if (stored?.classifierResults[classifier]) return;
  const resume = yield* findReadyResume(resumeId);
  if (!resume) return;
  const { markdown } = yield* findJobPreparation(jobId);
  const { classifier: _, ...result } = yield* classify({
    classifier,
    jobMarkdown: markdown,
    resume: resume.markdown,
  });
  yield* saveResumeJobResults(resumeId, jobId, { classifierResults: { [classifier]: result } });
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

/* Persistence of the job list entry. */

/** A resume's computed results for one job: its match and match classifier results. */
interface ResumeJobResults {
  match?: Match;
  classifierResults: MatchClassifierResults;
}

/** The resume's stored results for the job; undefined when the job is not in its job list. */
const findResumeJobResults = Effect.fn("JobProcessing.findResumeJobResults")(function* (
  resumeId: string,
  jobId: string,
): Effect.fn.Return<ResumeJobResults | undefined, JobStoreError> {
  const [row] = yield* jobStoreQuery("findResumeJobResults", () =>
    db
      .select({
        asOf: resumeJobs.matchedAsOf,
        criterionAssessments: resumeJobs.criterionAssessments,
        classifierResults: resumeJobs.classifierResults,
      })
      .from(resumeJobs)
      .where(and(eq(resumeJobs.resumeId, resumeId), eq(resumeJobs.jobId, jobId))),
  );
  if (!row) return undefined;
  const { asOf, criterionAssessments, classifierResults } = row;
  return {
    ...(criterionAssessments !== null && {
      match: matchSchema.parse({ asOf, criterionAssessments }),
    }),
    classifierResults: matchClassifierResultsSchema.parse(classifierResults ?? {}),
  };
});

/**
 * Adds the job to the resume's job list and stores results atomically; triage and labels are never
 * touched. Stores the match only if none is stored, so the first stored match wins, and makes the
 * entry ready; adds missing classifier results, keeping stored ones. Without a match the match
 * status is kept, or processing for a new entry.
 */
const saveResumeJobResults = Effect.fn("JobProcessing.saveResumeJobResults")(function* (
  resumeId: string,
  jobId: string,
  { match, classifierResults }: ResumeJobResults,
): Effect.fn.Return<void, JobStoreError> {
  const storeMatch = sql`${resumeJobs.criterionAssessments} is null and excluded.criterion_assessments is not null`;
  yield* jobStoreQuery("saveResumeJobResults", () =>
    db
      .insert(resumeJobs)
      .values({
        resumeId,
        jobId,
        matchStatus: match ? "ready" : "processing",
        matchedAsOf: match?.asOf ?? null,
        criterionAssessments: match?.criterionAssessments ?? null,
        classifierResults,
      })
      .onConflictDoUpdate({
        target: [resumeJobs.resumeId, resumeJobs.jobId],
        set: {
          matchStatus: sql`case when ${storeMatch} then excluded.match_status else ${resumeJobs.matchStatus} end`,
          matchedAsOf: sql`case when ${storeMatch} then excluded.matched_as_of else ${resumeJobs.matchedAsOf} end`,
          criterionAssessments: sql`case when ${storeMatch} then excluded.criterion_assessments else ${resumeJobs.criterionAssessments} end`,
          classifierResults: sql`coalesce(excluded.classifier_results, '{}'::jsonb) || coalesce(${resumeJobs.classifierResults}, '{}'::jsonb)`,
        },
      }),
  );
});

/**
 * Adds the job to the resume's job list with a match status, unless a match is stored, which stays
 * ready: processing before the match is computed (a new entry, or a failed one being retried), or
 * failed after matching ended without storing one.
 */
function setMatchStatusUnlessMatched(
  operation: "startMatch" | "markMatchFailed",
  resumeId: string,
  jobId: string,
  matchStatus: "processing" | "failed",
) {
  return jobStoreQuery(operation, () =>
    db
      .insert(resumeJobs)
      .values({ resumeId, jobId, matchStatus })
      .onConflictDoUpdate({
        target: [resumeJobs.resumeId, resumeJobs.jobId],
        set: { matchStatus },
        setWhere: sql`${resumeJobs.criterionAssessments} is null`,
      }),
  );
}

/** Removes the stored match of a job list entry, so it is computed again; a missing entry is kept missing. */
function clearMatch(resumeId: string, jobId: string) {
  return jobStoreQuery("clearMatch", () =>
    db
      .update(resumeJobs)
      .set({ matchStatus: "processing", matchedAsOf: null, criterionAssessments: null })
      .where(and(eq(resumeJobs.resumeId, resumeId), eq(resumeJobs.jobId, jobId))),
  );
}

/** Removes one stored match classifier result of a job list entry, so it is computed again. */
function clearClassifierResult(resumeId: string, jobId: string, classifier: MatchClassifierId) {
  return jobStoreQuery("clearClassifierResult", () =>
    db
      .update(resumeJobs)
      .set({ classifierResults: sql`${resumeJobs.classifierResults} - ${classifier}::text` })
      .where(and(eq(resumeJobs.resumeId, resumeId), eq(resumeJobs.jobId, jobId))),
  );
}
