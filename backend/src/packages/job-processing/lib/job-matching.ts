/**
 * Computing a resume version's match for a job: its criterion assessments and each match classifier
 * result, persisted by the store, which owns the assessment status. `JobMatching` runs each
 * operation as one durable step.
 */
import { Clock, Effect } from "effect";

import { classify } from "#packages/classify";
import { matchResumeToJob } from "#packages/matching-core";

import type { ComputeResultError } from "../restate";
import { classifyJobListEntry, matchJobListEntry } from "./job-list-entry";
import { JobProcessingStore, type MatchClassifierId } from "./store";

/*
 * Each operation below computes one logical result and is one durable step: it reads what is
 * stored, skips work already done, and stores only what is absent. Stored results win over
 * concurrent candidates. With `recompute`, an operation computes its result again and replaces
 * the stored one; a resume no longer ready keeps its stored results.
 */

/**
 * Matches a ready resume against the job's stored structured job as of the current UTC month and
 * stores its criterion assessments, unless stored: stored assessments keep their month. Skips a
 * resume no longer ready, such as a deleted one; the job must have its structured job.
 */
export const matchResume = Effect.fn("JobProcessing.matchResume")(function* (
  resumeVersionId: string,
  jobId: string,
  recompute: boolean,
): Effect.fn.Return<void, ComputeResultError, JobProcessingStore.Service> {
  const { structured } = yield* (yield* JobProcessingStore.Service).findJobPreparation(jobId);
  if (!structured) return yield* Effect.die(new Error(`Job ${jobId} has no structured job`));
  yield* matchJobListEntry(resumeVersionId, jobId, {
    structuredJob: structured,
    recompute,
    assessCriterions: (resume) =>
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
export const classifyResumeJob = Effect.fn("JobProcessing.classifyResumeJob")(function* (
  resumeVersionId: string,
  jobId: string,
  classifier: MatchClassifierId,
  recompute: boolean,
): Effect.fn.Return<void, ComputeResultError, JobProcessingStore.Service> {
  yield* classifyJobListEntry(resumeVersionId, jobId, {
    classifier,
    recompute,
    computeResult: (resumeMarkdown) =>
      Effect.gen(function* () {
        const { markdown } = yield* (yield* JobProcessingStore.Service).findJobPreparation(jobId);
        const { classifier: _, ...result } = yield* classify({
          classifier,
          jobMarkdown: markdown,
          resume: resumeMarkdown,
        });
        return result;
      }),
  });
});
