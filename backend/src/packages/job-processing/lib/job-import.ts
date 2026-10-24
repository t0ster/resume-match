import { Clock, Effect } from "effect";

import type { ModelError } from "#lib/llm";
import { classify } from "#packages/classify";
import { type FetchJobError, fetchJob, identifyJob } from "#packages/job-sources";
import { type CriterionAssessment, matchResumeToJob } from "#packages/matching-core";
import {
  type StructuredJob,
  type StructuredJobEvidenceNotFound,
  extractStructuredJob,
} from "#packages/structured-job";

import type { JobStoreError } from "./errors";
import {
  type JobClassifierId,
  type MatchClassifierId,
  findJobPreparation,
  findReadyResume,
  findResumeJobResults,
  isJobStored,
  saveFetchedJob,
  saveJobPreparation,
  saveResumeJobResults,
  startMatch,
} from "./store";

/*
 * Each operation below computes one logical result, or finds the job, and is one durable step:
 * it reads what is stored, skips work already done, and stores only what is absent. Stored
 * results win over concurrent candidates, so later steps read the stored winners rather than
 * anything computed here.
 */

/** Expected failures when finding or fetching a job by URL. */
export type FindJobError = FetchJobError | JobStoreError;

/** Expected failures when computing a structured job. */
export type StructureJobError = JobStoreError | ModelError | StructuredJobEvidenceNotFound;

/** Expected failures when computing a classifier result or a match. */
export type ComputeResultError = JobStoreError | ModelError;

/**
 * The ID of the job at `url`, fetching and storing it only when no job with that ID is stored.
 * A stored job is never fetched again: its Job Markdown stays the input of its results.
 */
export const findOrFetchJob = Effect.fn("JobProcessing.findOrFetchJob")(function* (
  url: string,
): Effect.fn.Return<string, FindJobError> {
  const pageUrl = new URL(url);
  const jobId = yield* identifyJob(pageUrl);
  if (yield* isJobStored(jobId)) return jobId;
  const fetched = yield* fetchJob(pageUrl);
  if (fetched.job.id !== jobId) {
    return yield* Effect.die(new Error(`Fetched job ${fetched.job.id} at ${url}, not ${jobId}`));
  }
  // A concurrently stored job wins; its Job Markdown is kept.
  yield* saveFetchedJob(fetched);
  return jobId;
});

/** Extracts and stores the job's structured job from its stored Job Markdown, unless stored. */
export const structureJob = Effect.fn("JobProcessing.structureJob")(function* (
  jobId: string,
): Effect.fn.Return<void, StructureJobError> {
  const { markdown, structured } = yield* findJobPreparation(jobId);
  if (structured) return;
  yield* saveJobPreparation(jobId, {
    structured: yield* extractStructuredJob(markdown),
    classifierResults: {},
  });
});

/** Computes and stores one job classifier result from the stored Job Markdown, unless stored. */
export const classifyJob = Effect.fn("JobProcessing.classifyJob")(function* (
  jobId: string,
  classifier: JobClassifierId,
): Effect.fn.Return<void, ComputeResultError> {
  const { markdown, classifierResults } = yield* findJobPreparation(jobId);
  if (classifierResults[classifier]) return;
  const { classifier: _, ...result } = yield* classify({ classifier, jobMarkdown: markdown });
  yield* saveJobPreparation(jobId, { classifierResults: { [classifier]: result } });
});

/**
 * Matches a ready resume against the job's stored structured job as of the current UTC month and
 * stores the match, unless one is stored: a stored match keeps its month. Adds the job to the
 * resume's job list as processing before matching. Skips a resume no longer ready, such as a deleted one; the job must have
 * its structured job.
 */
export const matchResume = Effect.fn("JobProcessing.matchResume")(function* (
  resumeId: string,
  jobId: string,
): Effect.fn.Return<void, ComputeResultError> {
  const job = yield* findJobPreparation(jobId);
  const { structured } = job;
  if (!structured) return yield* Effect.die(new Error(`Job ${jobId} has no structured job`));
  const stored = yield* findResumeJobResults(resumeId, jobId);
  if (stored?.match) {
    assertMatchesStructure(stored.match.criterionAssessments, structured.criterions, jobId);
    return;
  }
  const resume = yield* findReadyResume(resumeId);
  if (!resume) return;
  yield* startMatch(resumeId, jobId);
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
 */
export const classifyResumeJob = Effect.fn("JobProcessing.classifyResumeJob")(function* (
  resumeId: string,
  jobId: string,
  classifier: MatchClassifierId,
): Effect.fn.Return<void, ComputeResultError> {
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
