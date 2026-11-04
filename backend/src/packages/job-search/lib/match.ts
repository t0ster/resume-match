/**
 * The Match lifecycle: how one resume version's Match for a job is filled or recomputed. A Match is
 * processing from when matching starts, ready once its criterion assessments are stored, failed
 * when computing them ended for good; each match classifier result is stored on its own, and a
 * classifier failure leaves only that result missing. Pairs are serialized by `PairMatching`
 * (keyed by {@link pairKey}); each result is computed by one `JobMatching` step invocation.
 */
import { Restate } from "@t0ster/restate-effect";
import { Array, DateTime, Effect, Schema } from "effect";

import { isRetryableModelError, type ModelError, modelErrorSchema } from "#lib/llm";
import { type MatchClassifierId, matchClassifierIdSchema } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import { JobCatalog } from "#packages/job-catalog/service";
import type { Assessment, CriterionAssessment } from "#packages/matching-core/schema";
import { MatchingCore } from "#packages/matching-core/service";
import type { ResumeVersionId } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import type { JobCriterion, JobId, StructuredJob } from "#packages/structured-job/schema";

import { JobMatching, type MatchPair, MatchingIncomplete, PairMatching } from "../restate";
import type { JobListMatch } from "../schema";
import { JobSearchStore } from "./store";

/*
 * Each operation below computes one logical result and is one durable step: it reads what is
 * stored, skips work already done, and stores only what is absent. Stored results win over
 * concurrent candidates. With `recompute`, an operation computes its result again and replaces
 * the stored one; a resume no longer ready keeps its stored results.
 */

/**
 * A match's criterion counts by importance and assessment, as the job list shows them; null without
 * assessments. Inconsistent matches are defects: never present partial or ambiguously attributed counts.
 * Untraced: runs once per match row, so a span each would flood traces.
 */
const summarizeJobMatch = Effect.fnUntraced(function* (
  assessments: readonly { criterionId: string; assessment: Assessment }[] | null,
  structuredJob: {
    criterions: readonly { id: string; importance: JobCriterion["importance"] }[];
  } | null,
): Effect.fn.Return<JobListMatch["summary"]> {
  if (assessments === null) return null;
  if (structuredJob === null) {
    return yield* Effect.die(new Error("Job match summary has assessments but no structured job"));
  }
  const criterions = new Map(
    structuredJob.criterions.map((criterion) => [criterion.id, criterion]),
  );
  if (criterions.size !== structuredJob.criterions.length) {
    return yield* Effect.die(
      new Error("Job match summary has duplicate structured job criterion IDs"),
    );
  }
  const summary = {
    required: { met: 0, not_met: 0, unknown: 0 },
    preferred: { met: 0, not_met: 0, unknown: 0 },
  };
  const assessedIds = new Set<string>();
  for (const { criterionId, assessment } of assessments) {
    const criterion = criterions.get(criterionId);
    if (!criterion) {
      return yield* Effect.die(new Error("Job match summary references an unknown criterion ID"));
    }
    if (assessedIds.has(criterionId)) {
      return yield* Effect.die(new Error("Job match summary has duplicate criterion assessments"));
    }
    assessedIds.add(criterionId);
    summary[criterion.importance][assessment]++;
  }
  if (assessedIds.size !== criterions.size) {
    return yield* Effect.die(new Error("Job match summary is missing criterion assessments"));
  }
  return summary;
});
/**
 * Matches a ready resume against the job copy's structured job as of the current UTC month and
 * stores its criterion assessments, unless stored: stored assessments keep their month and are
 * checked against the structured job. Skips a resume no longer ready, such as a deleted one; the
 * job must have its structured job. Marks processing only after loading the resume.
 */
const assessCriterions = Effect.fn("assessCriterions")(function* (
  resumeVersionId: ResumeVersionId,
  jobId: JobId,
  recompute: boolean,
): Effect.fn.Return<
  void,
  ModelError,
  JobSearchStore.Service | Profile.Service | MatchingCore.Service
> {
  const store = yield* JobSearchStore.Service;
  const { structured } = yield* store.findJobAnalysis(jobId);
  if (!structured) return yield* Effect.die(new Error(`Job ${jobId} has no structured job`));
  if (!recompute) {
    const stored = yield* store.findStoredMatch(resumeVersionId, jobId);
    if (stored?.assessments) {
      assertAssessesCriterions(
        stored.assessments.criterionAssessments,
        structured.criterions,
        jobId,
      );
      return;
    }
  }
  const resume = yield* (yield* Profile.Service).findReadyResumeVersion(resumeVersionId);
  if (!resume) return;
  yield* store.startMatching(resumeVersionId, jobId, { recompute });
  const asOf = DateTime.formatIso(yield* DateTime.now).slice(0, 7);
  const criterionAssessments = yield* (yield* MatchingCore.Service).assessCriterions({
    resume: resume.structured,
    job: structured,
    asOf,
  });
  const summary = yield* summarizeJobMatch(criterionAssessments, structured);
  if (!summary) return yield* Effect.die(new Error("Criterion assessments have no summary"));
  yield* store.storeCriterionAssessments(resumeVersionId, jobId, {
    asOf,
    criterionAssessments,
    summary,
  });
});

/**
 * Computes and stores one match classifier result from the resume's and the job's stored
 * Markdown, unless stored. Skips a version no longer ready,
 * which keeps its results; triage is untouched.
 */
const classifyMatch = Effect.fn("classifyMatch")(function* (
  resumeVersionId: ResumeVersionId,
  jobId: JobId,
  classifier: MatchClassifierId,
  recompute: boolean,
): Effect.fn.Return<
  void,
  ModelError,
  JobSearchStore.Service | JobCatalog.Service | Profile.Service | Classify.Service
> {
  const store = yield* JobSearchStore.Service;
  if (!recompute) {
    const stored = yield* store.findStoredMatch(resumeVersionId, jobId);
    if (stored?.classifierResults[classifier]) return;
  }
  const resume = yield* (yield* Profile.Service).findReadyResumeVersion(resumeVersionId);
  if (!resume) return;
  const { markdown } = yield* (yield* JobCatalog.Service).getJob(jobId).pipe(Effect.orDie);
  const result = yield* (yield* Classify.Service).classify({
    classifier,
    jobMarkdown: markdown,
    resumeMarkdown: resume.markdown,
  });
  yield* store.storeClassifierResult(resumeVersionId, jobId, classifier, result, {
    replace: recompute,
  });
});

/** Stored criterion assessments cover exactly the structured job's criterions, or a defect. */
function assertAssessesCriterions(
  assessments: readonly CriterionAssessment[],
  criterions: StructuredJob["criterions"],
  jobId: JobId,
): void {
  const assessed = assessments.map(({ criterionId }) => criterionId).join(" ");
  if (assessed !== criterions.map(({ id }) => id).join(" ")) {
    throw new Error(
      `Stored criterion assessments for job ${jobId} do not cover its structured job criterions`,
    );
  }
}

const jobMatching = Restate.client(JobMatching);
const pairMatching = Restate.client(PairMatching);

/** Model failures worth another step attempt; the handler layer's `runRetry` bounds attempts. */
const modelRetry = { while: (error: ModelError) => isRetryableModelError(error) };

/** The `PairMatching` key of a pair. */
const pairKey = ({ resumeVersionId, jobId }: MatchPair) => JSON.stringify([resumeVersionId, jobId]);

/**
 * Starts filling each pair's Match without waiting: each pair is its own `PairMatching`
 * invocation, so its failure or defect never reaches this caller or another pair.
 */
export const requestFillMatches = (pairs: ReadonlyArray<MatchPair>) =>
  Effect.forEach(
    pairs,
    (pair) => pairMatching.key(pairKey(pair)).matchMissing(pair, { discard: true }),
    { discard: true },
  );

/** Recomputes the pair's Match through `PairMatching` and waits until every result settled. */
export const requestRecomputeMatch = (pair: MatchPair) =>
  pairMatching.key(pairKey(pair)).recompute(pair);

/**
 * Computes the Match's results one `JobMatching` call after another: criterion assessments, then
 * each match classifier. Fails with {@link MatchingIncomplete} when any could not be computed.
 */
// Sequential, not `Restate.all`: a defect then stops before the next call starts, so no child
// call is still running when the pair's invocation ends and the next one is admitted.
const computeMatch = Effect.fn("computeMatch")(function* ({
  resumeVersionId,
  jobId,
  recompute,
}: MatchPair & { recompute: boolean }) {
  const results = [
    yield* Restate.result(jobMatching.assessCriterions({ resumeVersionId, jobId, recompute })),
  ];
  for (const classifier of matchClassifierIdSchema.literals) {
    results.push(
      yield* Restate.result(
        jobMatching.classifyMatch({ resumeVersionId, jobId, classifier, recompute }),
      ),
    );
  }
  const errors = Array.getFailures(results);
  if (errors.length > 0) {
    return yield* new MatchingIncomplete({ failed: errors.length, total: results.length, errors });
  }
});

/**
 * `PairMatching.matchMissing`: computes only the Match's absent results (also retrying failed
 * assessments). A complete Match (assessments and every match classifier stored) is read in one
 * journaled step and starts nothing. Failures stay visible on the stored Match.
 */
export const fillMatch = Effect.fn("fillMatch")(function* (pair: MatchPair) {
  const store = yield* JobSearchStore.Service;
  const complete = yield* Restate.run(
    "read-match",
    Effect.map(
      store.findStoredMatch(pair.resumeVersionId, pair.jobId),
      (stored) =>
        stored?.assessments !== undefined &&
        matchClassifierIdSchema.literals.every(
          (classifier) => stored.classifierResults[classifier],
        ),
    ),
    { success: Schema.Boolean, error: Schema.Never },
  );
  if (complete) return;
  yield* computeMatch({ ...pair, recompute: false }).pipe(
    Effect.catchTag("MatchingIncomplete", () => Effect.void),
  );
});

/** `PairMatching.recompute`: replaces every result of the Match; assessments are cleared first. */
export const recomputeMatch = (pair: MatchPair) => computeMatch({ ...pair, recompute: true });

/**
 * `JobMatching.assessCriterions`: one step; when it ends for good without criterion assessments
 * (a declared failure or a defect), the Match is marked failed unless assessments are stored.
 */
export const assessCriterionsStep = ({
  resumeVersionId,
  jobId,
  recompute,
}: MatchPair & { recompute: boolean }) =>
  Restate.run("assess-criterions", assessCriterions(resumeVersionId, jobId, recompute), {
    success: Schema.Void,
    error: modelErrorSchema,
    retry: modelRetry,
  }).pipe(
    Restate.onError(() =>
      Effect.gen(function* () {
        const store = yield* JobSearchStore.Service;
        yield* Restate.run("mark-match-failed", store.markMatchingFailed(resumeVersionId, jobId), {
          success: Schema.Void,
          error: Schema.Never,
        });
      }).pipe(Effect.orDie),
    ),
  );

/** `JobMatching.classifyMatch`: one step storing one match classifier result on its own. */
export const classifyMatchStep = ({
  resumeVersionId,
  jobId,
  classifier,
  recompute,
}: MatchPair & { classifier: MatchClassifierId; recompute: boolean }) =>
  Restate.run(
    `classify-${classifier}`,
    classifyMatch(resumeVersionId, jobId, classifier, recompute),
    { success: Schema.Void, error: modelErrorSchema, retry: modelRetry },
  );
