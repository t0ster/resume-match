/**
 * Computing a resume version's match for a job: its criterion assessments and each match classifier
 * result, persisted by the store, which owns the assessment status. `JobMatching` runs each
 * operation as one durable step; it records failure only after matching's retries have ended.
 */
import { DateTime, Effect } from "effect";

import type { MatchClassifierId } from "#packages/classify/schema";
import { Classify } from "#packages/classify/service";
import type { ComputeResultError } from "#packages/job-catalog/restate";
import { JobCatalog } from "#packages/job-catalog/service";
import type { CriterionAssessment } from "#packages/matching-core/schema";
import { MatchingCore } from "#packages/matching-core/service";
import type { ResumeVersionId } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import type { JobId, StructuredJob } from "#packages/structured-job/schema";

import { JobProcessingStore } from "./store";

/*
 * Each operation below computes one logical result and is one durable step: it reads what is
 * stored, skips work already done, and stores only what is absent. Stored results win over
 * concurrent candidates. With `recompute`, an operation computes its result again and replaces
 * the stored one; a resume no longer ready keeps its stored results.
 */

/**
 * Matches a ready resume against the job's stored structured job as of the current UTC month and
 * stores its criterion assessments, unless stored: stored assessments keep their month and are
 * checked against the structured job. Skips a resume no longer ready, such as a deleted one; the
 * job must have its structured job. Marks processing only after loading the resume.
 */
export const assessCriterions = Effect.fn("assessCriterions")(function* (
  resumeVersionId: ResumeVersionId,
  jobId: JobId,
  recompute: boolean,
): Effect.fn.Return<
  void,
  ComputeResultError,
  JobProcessingStore.Service | JobCatalog.Service | Profile.Service | MatchingCore.Service
> {
  const store = yield* JobProcessingStore.Service;
  const { structured } = yield* (yield* JobCatalog.Service).findJobPreparation(jobId);
  if (!structured) return yield* Effect.die(new Error(`Job ${jobId} has no structured job`));
  if (!recompute) {
    const stored = yield* store.findMatch(resumeVersionId, jobId);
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
  yield* store.storeCriterionAssessments(resumeVersionId, jobId, { asOf, criterionAssessments });
});

/**
 * Computes and stores one match classifier result from the resume's and the job's stored
 * Markdown, unless stored; adds the job to the profile's job list. Skips a version no longer ready,
 * which keeps its results; triage is untouched.
 */
export const classifyMatch = Effect.fn("classifyMatch")(function* (
  resumeVersionId: ResumeVersionId,
  jobId: JobId,
  classifier: MatchClassifierId,
  recompute: boolean,
): Effect.fn.Return<
  void,
  ComputeResultError,
  JobProcessingStore.Service | JobCatalog.Service | Profile.Service | Classify.Service
> {
  const store = yield* JobProcessingStore.Service;
  if (!recompute) {
    const stored = yield* store.findMatch(resumeVersionId, jobId);
    if (stored?.classifierResults[classifier]) return;
  }
  const resume = yield* (yield* Profile.Service).findReadyResumeVersion(resumeVersionId);
  if (!resume) return;
  const { markdown } = yield* (yield* JobCatalog.Service).findJobPreparation(jobId);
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
