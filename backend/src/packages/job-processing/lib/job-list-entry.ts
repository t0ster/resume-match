/**
 * Computes a resume version's match: its criterion assessments and match classifier results,
 * reusing stored results unless recomputing. Loads ready resumes and delegates atomic persistence
 * and assessment status to the store. The durable caller records failure only after matching's
 * retries have ended.
 */
import { Effect } from "effect";

import type { CriterionAssessment } from "#packages/matching-core/schema";
import type { StructuredJob } from "#packages/structured-job/schema";
import type { StructuredResume } from "#packages/structured-resume/schema";

import type { ComputeResultError } from "../restate";
import {
  type DatedCriterionAssessments,
  JobProcessingStore,
  type MatchClassifierId,
  type MatchClassifierResults,
} from "./store";

/**
 * Stores criterion assessments computed from the ready resume, skipping stored ones unless
 * `recompute`. Checks reused assessments against the structured job; a resume no longer ready keeps
 * its results. Marks processing only after loading the resume. The caller records failure after
 * retries end.
 */
export const matchJobListEntry = Effect.fn("JobListEntry.matchJobListEntry")(function* (
  resumeVersionId: string,
  jobId: string,
  {
    structuredJob,
    recompute,
    assessCriterions,
  }: {
    structuredJob: StructuredJob;
    recompute: boolean;
    assessCriterions: (
      resume: StructuredResume,
    ) => Effect.Effect<DatedCriterionAssessments, ComputeResultError, JobProcessingStore.Service>;
  },
): Effect.fn.Return<void, ComputeResultError, JobProcessingStore.Service> {
  if (!recompute) {
    const stored = yield* (yield* JobProcessingStore.Service).findMatch(resumeVersionId, jobId);
    if (stored?.assessments) {
      assertMatchesStructure(
        stored.assessments.criterionAssessments,
        structuredJob.criterions,
        jobId,
      );
      return;
    }
  }
  const resume = yield* (yield* JobProcessingStore.Service).findReadyResumeVersion(resumeVersionId);
  if (!resume) return;
  yield* (yield* JobProcessingStore.Service).startMatching(resumeVersionId, jobId, { recompute });
  const assessments = yield* assessCriterions(resume.structured);
  yield* (yield* JobProcessingStore.Service).storeCriterionAssessments(
    resumeVersionId,
    jobId,
    assessments,
  );
});

/**
 * Stores one match classifier result computed from the ready resume's Markdown, skipping stored
 * results unless `recompute`. A resume no longer ready keeps its results; triage is untouched.
 */
export const classifyJobListEntry = Effect.fn("JobListEntry.classifyJobListEntry")(function* <
  K extends MatchClassifierId,
>(
  resumeVersionId: string,
  jobId: string,
  {
    classifier,
    recompute,
    computeResult,
  }: {
    classifier: K;
    recompute: boolean;
    computeResult: (
      resumeMarkdown: string,
    ) => Effect.Effect<
      NonNullable<MatchClassifierResults[K]>,
      ComputeResultError,
      JobProcessingStore.Service
    >;
  },
): Effect.fn.Return<void, ComputeResultError, JobProcessingStore.Service> {
  if (!recompute) {
    const stored = yield* (yield* JobProcessingStore.Service).findMatch(resumeVersionId, jobId);
    if (stored?.classifierResults[classifier]) return;
  }
  const resume = yield* (yield* JobProcessingStore.Service).findReadyResumeVersion(resumeVersionId);
  if (!resume) return;
  const result = yield* computeResult(resume.markdown);
  yield* (yield* JobProcessingStore.Service).storeClassifierResult(
    resumeVersionId,
    jobId,
    classifier,
    result,
    { replace: recompute },
  );
});

/**
 * Stored criterion assessments assess exactly the structured job's criterions; otherwise a defect.
 */
function assertMatchesStructure(
  assessments: readonly CriterionAssessment[],
  criterions: StructuredJob["criterions"],
  jobId: string,
): void {
  const assessed = assessments.map(({ criterionId }) => criterionId).join(" ");
  if (assessed !== criterions.map(({ id }) => id).join(" ")) {
    throw new Error(
      `Stored criterion assessments for job ${jobId} do not match its structured job criterions`,
    );
  }
}
