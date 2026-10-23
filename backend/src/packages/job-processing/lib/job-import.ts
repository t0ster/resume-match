import { classify } from "#packages/classify";
import { fetchJob } from "#packages/job-sources";
import { matchResumeToJob } from "#packages/matching-core";
import { extractStructuredJob } from "#packages/structured-job";

import {
  findJobPreparation,
  findReadyResume,
  findStoredMatch,
  saveFetchedJob,
  saveJobPreparation,
  saveMatch,
} from "./store";

/**
 * Fetches a job page, stores the job, and prepares it for matching: its structured job and job
 * classifiers are published together, only after all succeed. Retries repeat an unfinished
 * preparation; completed preparations and stored descriptions are immutable. Returns the job
 * ID, not the computed structure: matching must read the stored winner of concurrent attempts.
 */
export async function importJobFromUrl(url: string): Promise<string> {
  const fetched = await fetchJob(new URL(url));
  const jobId = fetched.job.id;
  await saveFetchedJob(fetched);

  const stored = await findJobPreparation(jobId);
  if (stored.preparation) return jobId;

  const [structured, professionalism, extended] = await Promise.all([
    extractStructuredJob(stored.markdown),
    classify({ classifier: "job-professionalism", jobMarkdown: stored.markdown }),
    classify({ classifier: "job-professionalism-extended", jobMarkdown: stored.markdown }),
  ]);
  await saveJobPreparation(jobId, {
    structured,
    classifierResults: {
      "job-professionalism": { score: professionalism.score },
      "job-professionalism-extended": { score: extended.score, aspects: extended.aspects },
    },
  });
  return jobId;
}

/**
 * Matches a ready resume against a prepared job and adds the job to the resume's job list:
 * assessments, their UTC month, and both classifiers are published together, only after all
 * succeed. A completed match is reused unchanged; a failed attempt writes nothing. A resume
 * deleted before it is read is skipped; deletion during computation does not cancel the work.
 */
export async function matchImportedJob(resumeId: string, jobId: string): Promise<void> {
  if (await findStoredMatch(resumeId, jobId)) return;

  const resume = await findReadyResume(resumeId);
  if (!resume) return;
  const job = await findJobPreparation(jobId);
  const { preparation } = job;
  if (!preparation) throw new Error(`Job ${jobId} has no prepared job to match`);

  const asOf = new Date().toISOString().slice(0, 7);
  const [criterionAssessments, relevance, seniority] = await Promise.all([
    matchResumeToJob(resume.structured, preparation.structured, asOf),
    classify({ classifier: "cv-relevance", jobMarkdown: job.markdown, resume: resume.markdown }),
    classify({ classifier: "seniority-fit", jobMarkdown: job.markdown, resume: resume.markdown }),
  ]);
  await saveMatch(resumeId, jobId, {
    asOf,
    criterionAssessments,
    classifierResults: {
      "cv-relevance": { score: relevance.score },
      "seniority-fit": { score: seniority.score },
    },
  });
}
