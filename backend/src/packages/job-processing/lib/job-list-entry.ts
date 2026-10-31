/**
 * Computes a resume version's match and classifier results, reusing stored results unless
 * recomputing. Loads ready resumes and delegates atomic persistence and match status to the store.
 * The durable caller records failure only after matching's retries have ended.
 */
import { Effect } from "effect";

import type { CriterionAssessment } from "#packages/matching-core/schema";
import type { StructuredJob } from "#packages/structured-job/schema";
import type { StructuredResume } from "#packages/structured-resume/schema";

import type { ComputeResultError } from "../restate";
import {
  JobProcessingStore,
  type Match,
  type MatchClassifierId,
  type MatchClassifierResults,
} from "./store";

/**
 * Stores a match computed from the ready resume, skipping stored matches unless `recompute`.
 * Checks a reused match against the structured job; a resume no longer ready keeps its results.
 * Marks processing only after loading the resume. The caller records failure after retries end.
 */
export const matchJobListEntry = Effect.fn("JobListEntry.matchJobListEntry")(function* (
  resumeVersionId: string,
  jobId: string,
  {
    structuredJob,
    recompute,
    computeMatch,
  }: {
    structuredJob: StructuredJob;
    recompute: boolean;
    computeMatch: (
      resume: StructuredResume,
    ) => Effect.Effect<Match, ComputeResultError, JobProcessingStore.Service>;
  },
): Effect.fn.Return<void, ComputeResultError, JobProcessingStore.Service> {
  if (!recompute) {
    const stored = yield* (yield* JobProcessingStore.Service).findResumeJobResults(
      resumeVersionId,
      jobId,
    );
    if (stored?.match) {
      assertMatchesStructure(stored.match.criterionAssessments, structuredJob.criterions, jobId);
      return;
    }
  }
  const resume = yield* (yield* JobProcessingStore.Service).findReadyResumeVersion(resumeVersionId);
  if (!resume) return;
  yield* (yield* JobProcessingStore.Service).startMatch(resumeVersionId, jobId, { recompute });
  const match = yield* computeMatch(resume.structured);
  yield* (yield* JobProcessingStore.Service).storeMatch(resumeVersionId, jobId, match);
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
    const stored = yield* (yield* JobProcessingStore.Service).findResumeJobResults(
      resumeVersionId,
      jobId,
    );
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
