/**
 * The Match lifecycle: how one resume version's Match for a job is filled. Its match classifier
 * results are computed automatically, each stored on its own; a classifier failure leaves only that
 * result missing. Its criterion assessments are computed only on request: the assessment is
 * processing from the request, ready once they are stored, failed when computing them (or the
 * job's structured job, extracted first when absent) ended for good. Pairs are serialized by
 * `PairMatching` (keyed by {@link pairKey}); each result is computed by one `JobMatching` step
 * invocation. Every match write step is followed by `MatchChanged` with the match's persisted
 * list facts.
 */
import { Restate } from "@t0ster/restate-effect";
import { DateTime, Effect, Schema } from "effect";

import { isRetryableModelError, modelErrorSchema } from "#lib/llm/errors";
import * as Semaphore from "#lib/semaphore";
import { type MatchClassifierId, matchClassifierIdSchema } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import type { Assessment, CriterionAssessment } from "#packages/matching-core/schema";
import { MatchingCore } from "#packages/matching-core/service";
import { Postings } from "#packages/postings/service";
import { matchesJob } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import type { JobCriterion, JobId, StructuredJob } from "#packages/structured-job/schema";

import { JobAnalysis, JobMatching, type MatchPair, PairMatching, pairKey } from "../restate";
import { matchChangedSchema } from "../schema";
import { JobExclusions, MatchChangedListener } from "../service";
import { gatewaySemaphore } from "./gateway-permit";
import { PipelineStore } from "./store";

/*
 * Each operation below computes one logical result and is one durable step: it reads what is
 * stored, skips work already done, and stores only what is absent. Stored results win over
 * concurrent candidates; a resume no longer ready keeps its stored results.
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
) {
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
 * What matching reads of a resume version: its Markdown (profile) and structured resume (its
 * analysis); undefined unless it is matchable, its text and analysis are ready and its resume is
 * not deleted.
 */
const readyResume = Effect.fnUntraced(function* ({ resumeVersionId, profileId, jobId }: MatchPair) {
  const version = yield* (yield* Profile.Service).getResumeVersion(resumeVersionId);
  if (
    version?.profileId !== profileId ||
    version.nonMatchable ||
    version.textStatus !== "ready" ||
    version.markdown === null ||
    !matchesJob(version.matchingScope, jobId)
  )
    return undefined;
  const store = yield* PipelineStore.Service;
  if (!(yield* store.hasImportedJob(profileId, jobId))) return undefined;
  const [analysis] = yield* store.findResumeAnalyses([resumeVersionId]);
  if (analysis?.status !== "ready" || analysis.structured === null) return undefined;
  return { markdown: version.markdown, structured: analysis.structured };
});

/**
 * Whether the profile's matching excludes the pair's job. Checked before starting new work: when
 * assessment starts and before each classifier call, not inside the assessment step, so an
 * admitted assessment always finishes ready or failed, never left processing.
 */
const isExcluded = Effect.fnUntraced(function* ({ profileId, jobId }: MatchPair) {
  const excluded = yield* (yield* JobExclusions).excludedJobIds(profileId, [jobId]);
  return excluded.length > 0;
});

/** The job's stored structured job; a job without one is a defect here. */
const requireStructuredJob = Effect.fnUntraced(function* (jobId: JobId) {
  const analysis = yield* (yield* PipelineStore.Service).getJobAnalysis(jobId);
  if (!analysis?.structured)
    return yield* Effect.die(new Error(`Job ${jobId} has no structured job`));
  return analysis.structured;
});

/**
 * Whether the pair still needs criterion assessments; if so, marks the match processing. Stored
 * assessments are kept; a resume no longer ready, such as a deleted one, or a job its profile's
 * matching excludes needs none. Marks processing only after loading the resume.
 */
const startAssessment = Effect.fn("startAssessment")(function* (pair: MatchPair) {
  const store = yield* PipelineStore.Service;
  if (yield* isExcluded(pair)) return false;
  const resume = yield* readyResume(pair);
  if (!resume) return false;
  const stored = yield* store.findStoredMatch(pair.resumeVersionId, pair.jobId);
  if (stored?.assessments) return false;
  yield* store.startMatching(pair);
  return true;
});

/**
 * Matches the ready resume against the job's structured job as of the current UTC month and
 * stores its criterion assessments, unless stored: stored assessments keep their month and are
 * checked against the structured job; skips a resume no longer ready.
 */
const assessCriterions = Effect.fn("assessCriterions")(function* (pair: MatchPair) {
  const store = yield* PipelineStore.Service;
  const resume = yield* readyResume(pair);
  if (!resume) return;
  const structured = yield* requireStructuredJob(pair.jobId);
  // Checked again in this step: a retry after its write committed must not call the model again.
  const stored = yield* store.findStoredMatch(pair.resumeVersionId, pair.jobId);
  if (stored?.assessments) {
    assertAssessesCriterions(
      stored.assessments.criterionAssessments,
      structured.criterions,
      pair.jobId,
    );
    return;
  }
  const asOf = DateTime.formatIso(yield* DateTime.now).slice(0, 7);
  const criterionAssessments = yield* (yield* MatchingCore.Service).assessCriterions({
    resume: resume.structured,
    job: structured,
    asOf,
  });
  const summary = yield* summarizeJobMatch(criterionAssessments, structured);
  if (!summary) return yield* Effect.die(new Error("Criterion assessments have no summary"));
  yield* store.storeCriterionAssessments(pair, { asOf, criterionAssessments, summary });
});

/**
 * Computes and stores one match classifier result from the resume's and the job's stored
 * Markdown, unless stored. Skips a version no longer ready, which keeps its results, and a job its
 * profile's matching excludes.
 */
const classifyMatch = Effect.fn("classifyMatch")(function* (
  pair: MatchPair,
  classifier: MatchClassifierId,
) {
  const store = yield* PipelineStore.Service;
  const stored = yield* store.findStoredMatch(pair.resumeVersionId, pair.jobId);
  if (stored?.classifierResults[classifier]) return;
  if (yield* isExcluded(pair)) return;
  const resume = yield* readyResume(pair);
  if (!resume) return;
  const {
    posting: { markdown },
  } = yield* (yield* Postings.Service).getJob(pair.jobId).pipe(Effect.orDie);
  const result = yield* (yield* Classify.Service).classify({
    classifier,
    jobMarkdown: markdown,
    resumeMarkdown: resume.markdown,
  });
  yield* store.storeClassifierResult(pair, classifier, result);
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
const jobAnalysis = Restate.client(JobAnalysis);

/**
 * After a match write step (or one that skipped its write): reads the match's persisted list facts
 * in a separate journaled step, then sends them to the listener outside the step, so the send is
 * journaled once. Nothing is sent while no match is stored.
 */
const notifyMatchChanged = (pair: MatchPair) =>
  Effect.gen(function* () {
    const store = yield* PipelineStore.Service;
    const change = yield* Restate.run(
      "read-match-snapshot",
      store.findMatchChange(pair.resumeVersionId, pair.jobId),
      { success: Schema.UndefinedOr(matchChangedSchema), error: Schema.Never },
    );
    if (change) yield* (yield* MatchChangedListener).matchChanged(change);
  });

/**
 * Starts classifying each pair without waiting: each pair is its own `PairMatching` invocation,
 * so its failure or defect never reaches this caller or another pair.
 */
export const requestClassifyMatches = (pairs: ReadonlyArray<MatchPair>) =>
  Effect.forEach(
    pairs,
    (pair) => pairMatching.key(pairKey(pair)).classifyMissing(pair, { discard: true }),
    { discard: true },
  );

/**
 * `PairMatching.classifyMissing`: computes only the Match's absent match classifier results. A
 * Match with every one stored, or one whose job its profile's matching excludes, is read in one
 * journaled step and starts nothing. Failures stay visible as missing results.
 */
export const classifyMissing = Effect.fn("classifyMissing")(function* (pair: MatchPair) {
  const store = yield* PipelineStore.Service;
  const missing = yield* Restate.run(
    "read-match",
    Effect.gen(function* () {
      if (yield* isExcluded(pair)) return [];
      const stored = yield* store.findStoredMatch(pair.resumeVersionId, pair.jobId);
      return matchClassifierIdSchema.literals.filter(
        (classifier) => !stored?.classifierResults[classifier],
      );
    }),
    { success: Schema.Array(matchClassifierIdSchema), error: Schema.Never },
  );
  // Sequential, not `Restate.all`: a defect then stops before the next call starts, so no child
  // call is still running when the pair's invocation ends and the next one is admitted. Each
  // call's failure is ignored: it stays visible as a missing result.
  for (const classifier of missing) {
    yield* Restate.result(jobMatching.classifyMatch({ ...pair, classifier }));
  }
});

/**
 * `PairMatching.assessMissing`: computes the Match's criterion assessments unless stored; a
 * failure stays visible on the stored Match.
 */
export const assessMissing = (pair: MatchPair) =>
  Restate.result(jobMatching.assessCriterions(pair)).pipe(Effect.asVoid);

/** Marks the match failed unless assessments are stored, in one step, then notifies. */
const failAssessment = (pair: MatchPair) =>
  Effect.gen(function* () {
    const store = yield* PipelineStore.Service;
    yield* Restate.run("mark-match-failed", store.markMatchingFailed(pair), {
      success: Schema.Void,
      error: Schema.Never,
    });
    yield* notifyMatchChanged(pair);
  });

/**
 * `JobMatching.assessCriterions`: marks the match processing in one step, has `JobAnalysis`
 * extract the job's structured job when absent, then computes the assessments in another step;
 * when that ends for good without them (no structured job, a declared failure or a defect), the
 * Match is marked failed unless assessments are stored.
 */
export const assessCriterionsStep = (pair: MatchPair) =>
  Effect.gen(function* () {
    const started = yield* Restate.run("start-assessment", startAssessment(pair), {
      success: Schema.Boolean,
      error: Schema.Never,
    });
    if (!started) return;
    // The match is stored as processing from here on: any terminal failure must mark it failed.
    yield* Effect.gen(function* () {
      yield* notifyMatchChanged(pair);
      // Serialized per job, so concurrent assessments of one job extract it once.
      if (!(yield* jobAnalysis.key(pair.jobId).structure())) return yield* failAssessment(pair);
      yield* Restate.run("assess-criterions", assessCriterions(pair), {
        success: Schema.Void,
        error: modelErrorSchema,
        // The handler layer's `runRetry` bounds attempts.
        retry: { while: isRetryableModelError },
      }).pipe(Semaphore.withPermit(gatewaySemaphore));
      yield* notifyMatchChanged(pair);
    }).pipe(Restate.onError(() => failAssessment(pair).pipe(Effect.orDie)));
  });

/** `JobMatching.classifyMatch`: one step storing one match classifier result on its own. */
export const classifyMatchStep = ({
  classifier,
  ...pair
}: MatchPair & { classifier: MatchClassifierId }) =>
  Restate.run(`classify-${classifier}`, classifyMatch(pair, classifier), {
    success: Schema.Void,
    error: modelErrorSchema,
    retry: { while: isRetryableModelError },
  }).pipe(Effect.tap(() => notifyMatchChanged(pair)));
