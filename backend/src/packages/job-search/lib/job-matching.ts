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
import type { Assessment, CriterionAssessment } from "#packages/matching-core/schema";
import { MatchingCore } from "#packages/matching-core/service";
import type { ResumeVersionId } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import type { JobCriterion, JobId, StructuredJob } from "#packages/structured-job/schema";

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
export const summarizeJobMatch = Effect.fnUntraced(function* (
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
  JobSearchStore.Service | JobCatalog.Service | Profile.Service | MatchingCore.Service
> {
  const store = yield* JobSearchStore.Service;
  const { structured } = yield* (yield* JobCatalog.Service).findJobPreparation(jobId);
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
export const classifyMatch = Effect.fn("classifyMatch")(function* (
  resumeVersionId: ResumeVersionId,
  jobId: JobId,
  classifier: MatchClassifierId,
  recompute: boolean,
): Effect.fn.Return<
  void,
  ComputeResultError,
  JobSearchStore.Service | JobCatalog.Service | Profile.Service | Classify.Service
> {
  const store = yield* JobSearchStore.Service;
  if (!recompute) {
    const stored = yield* store.findStoredMatch(resumeVersionId, jobId);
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
