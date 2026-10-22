import { classify } from "#packages/classify";
import { fetchJob } from "#packages/job-sources";
import { matchResumeToJob } from "#packages/matching-core";
import { extractStructuredJob } from "#packages/structured-job";

import {
  findJobPreparation,
  findReadyResume,
  findStoredMatch,
  matchClassifierIds,
  saveFetchedJob,
  saveJobPreparation,
  saveMatch,
} from "./store";

/** Job-only classifiers run once per job description and shared by every resume. */
const jobClassifierIds = ["job-professionalism", "job-professionalism-extended"] as const;

/** Value of a settled result, or undefined when it failed. */
function fulfilledValue<T>(result: PromiseSettledResult<T>): T | undefined {
  return result.status === "fulfilled" ? result.value : undefined;
}

/** Rethrows the first failure among settled results, after their successes were stored. */
function throwFirstFailure(results: PromiseSettledResult<unknown>[]): void {
  const failure = results.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;
}

/**
 * Fetches a job page, stores the job, and prepares it for matching: its structured job and job
 * classifier results. A job already stored keeps its description; only missing results are
 * computed, and successful ones are stored even when another fails. Returns the job ID. Safe to
 * retry.
 */
export async function importJobFromUrl(url: string): Promise<string> {
  const fetched = await fetchJob(new URL(url));
  const jobId = fetched.job.id;
  await saveFetchedJob(fetched);

  const stored = await findJobPreparation(jobId);
  const missingClassifiers = jobClassifierIds.filter(
    (classifier) => stored.classifierResults[classifier] === undefined,
  );
  if (stored.structured && missingClassifiers.length === 0) return jobId;

  const [structured, ...classified] = await Promise.allSettled([
    stored.structured ?? extractStructuredJob(stored.markdown),
    ...missingClassifiers.map((classifier) =>
      classify({ classifier, jobMarkdown: stored.markdown }),
    ),
  ]);
  await saveJobPreparation(jobId, {
    structured: (structured && fulfilledValue(structured)) ?? null,
    classifierResults: {
      ...stored.classifierResults,
      ...Object.fromEntries(
        classified.flatMap((result) => {
          const value = fulfilledValue(result);
          if (!value) return [];
          const { classifier, ...classifierResult } = value;
          return [[classifier, classifierResult]];
        }),
      ),
    },
  });
  throwFirstFailure([...(structured ? [structured] : []), ...classified]);
  return jobId;
}

/** Outcome of matching one resume against one job; a deleted resume is not matched. */
export type ImportedJobMatch = "ready" | "resume-deleted";

/**
 * Matches a ready resume against a prepared job and adds the job to the resume's job list:
 * criterion assessments as of the current UTC month and resume–job classifier results. Keeps an
 * existing ready match and its results, computing only what is missing; successful results are
 * stored even when another fails. Safe to retry.
 */
export async function matchImportedJob(resumeId: string, jobId: string): Promise<ImportedJobMatch> {
  const stored = await findStoredMatch(resumeId, jobId);
  const missingClassifiers = matchClassifierIds.filter(
    (classifier) => stored?.classifierResults?.[classifier] === undefined,
  );
  if (stored?.criterionAssessments && missingClassifiers.length === 0) return "ready";

  const resume = await findReadyResume(resumeId);
  if (!resume) return "resume-deleted";
  const job = await findJobPreparation(jobId);
  const { structured } = job;
  if (!structured) throw new Error(`Job ${jobId} has no structured job to match`);

  const asOf = stored?.asOf ?? new Date().toISOString().slice(0, 7);
  const [assessed, ...classified] = await Promise.allSettled([
    stored?.criterionAssessments ?? matchResumeToJob(resume.structured, structured, asOf),
    ...missingClassifiers.map((classifier) =>
      classify({ classifier, jobMarkdown: job.markdown, resume: resume.markdown }),
    ),
  ]);
  const criterionAssessments = assessed && fulfilledValue(assessed);
  await saveMatch(resumeId, jobId, {
    ...(criterionAssessments && { asOf, criterionAssessments }),
    classifierResults: {
      ...stored?.classifierResults,
      ...Object.fromEntries(
        classified.flatMap((result) => {
          const value = fulfilledValue(result);
          return value ? [[value.classifier, { score: value.score }]] : [];
        }),
      ),
    },
  });
  throwFirstFailure([...(assessed ? [assessed] : []), ...classified]);
  return "ready";
}
