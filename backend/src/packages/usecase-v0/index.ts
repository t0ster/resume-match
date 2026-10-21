/**
 * Match store use cases: resumes matched and classified against jobs, keyed by their ids. The
 * store holds `resumes/<resumeId>/{resume.md,resume.json}`,
 * `jobs/<jobId>/{job.md,job.json,<job classifier>.json}` and
 * `matches/<resumeId>/<jobId>/{match.json,<resume–job classifier>.json}`, ids percent-encoded.
 * resume.json and job.json are built once, when missing, and never checked for freshness; delete
 * one to rebuild it. Matching and classifying overwrite their results.
 *
 * @packageDocumentation
 */
import type { ClassifierId, ClassifierResult } from "#packages/classify";
import type { MatchResult, MatchStore } from "#packages/match-store";
import {
  type Assessment,
  type CriterionAssessment,
  matchResumeToJob,
} from "#packages/matching-core";
import {
  extractStructuredJob,
  type Job,
  type JobCriterion,
  type JobSalary,
  type StructuredJob,
} from "#packages/structured-job";
import { extractStructuredVariant, type StructuredVariant } from "#packages/structured-variant";

import { readClassifierResults } from "./lib/classifiers";

export { runAllClassifiers, runClassifier } from "./lib/classifiers";

/** Met count out of all criterions of one importance in a match.json. */
export interface MetCount {
  met: number;
  total: number;
}

/** One job of a resume's job list, with its classifier results and match status. */
export interface JobSummary {
  /** Job id from job.md metadata, e.g. "djinni:853533". */
  jobId: string;
  /** Manual job tags shared by all resumes. */
  tags: string[];
  /** Whether the shared message_sent job tag is set. */
  messageSent: boolean;
  title: string;
  company: string;
  /** Job posting page. */
  url: string;
  salary?: JobSalary;
  /** Whether a match.json exists for the resume and job. */
  matched: boolean;
  /** Absent while the job is not matched yet. */
  required?: MetCount;
  preferred?: MetCount;
  /** Classifier results present for the job and resume. */
  classifiers: Partial<Record<ClassifierId, ClassifierResult>>;
}

/** Quoted evidence; quote is absent when a stored reference no longer resolves. */
export interface EvidenceQuote {
  id: string;
  quote?: string;
}

/** One criterion assessment with its job and resume evidence resolved. */
export interface ResolvedCriterionAssessment {
  criterionId: string;
  criterion: string;
  assessment: Assessment;
  jobEvidence: EvidenceQuote[];
  resumeEvidence: EvidenceQuote[];
  reason: string;
  followUpQuestion?: string;
}

/** A match grouped by criterion importance; unresolved criterion ids are omitted. */
export interface ResumeJobMatch {
  required: ResolvedCriterionAssessment[];
  preferred: ResolvedCriterionAssessment[];
}

/**
 * Matches the resume against the job, overwriting the resume–job match.json. Durations are
 * resolved as of the current month. Builds the resume's resume.json and the job's job.json
 * only when missing, so the job's criterion ids stay stable for every resume's match.
 */
export async function matchJob(store: MatchStore, resumeId: string, jobId: string): Promise<void> {
  const job = await requireJob(store, jobId);
  let structured = job.structured;
  if (!structured) {
    structured = await extractStructuredJob(job.markdown);
    await store.saveStructuredJob(jobId, structured);
  }
  const resume = await requireStructuredVariant(store, resumeId);
  const matches = await matchResumeToJob(resume, structured, currentMonth());
  await store.saveMatch({ jobId, resumeId, matches });
}

async function requireStructuredVariant(
  store: MatchStore,
  resumeId: string,
): Promise<StructuredVariant> {
  const stored = await store.getStructuredVariant(resumeId);
  if (stored) return stored;
  const document = await store.getResumeDocument(resumeId);
  if (document === undefined) {
    throw new Error(`Resume document ${resumeId} not found`);
  }
  const extracted = await extractStructuredVariant(document.markdown);
  await store.saveStructuredVariant(resumeId, extracted);
  return extracted;
}

/** Current month as "YYYY-MM", UTC. */
function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

/** Ids of the store's resumes, sorted. */
export function listResumes(store: MatchStore): Promise<string[]> {
  return store.listResumes();
}

/** Sets the shared message_sent job tag idempotently, preserving all other tags. */
export function setJobMessageSent(
  store: MatchStore,
  jobId: string,
  { sent }: { sent: boolean },
): Promise<void> {
  return sent ? store.addJobTag(jobId, "message_sent") : store.removeJobTag(jobId, "message_sent");
}

/** Every job of the store for one resume, newest posting first. */
export async function listResumeJobs(store: MatchStore, resumeId: string): Promise<JobSummary[]> {
  return Promise.all(
    (await orderedJobs(store)).map(async (job): Promise<JobSummary> => {
      const { id } = job;
      const match = await store.getMatch(resumeId, id);
      const groups = match && groupMatch(match, requireStructured(job));
      const tags = await store.getJobTags(id);
      if (tags === undefined) {
        throw new Error(`Job tags ${id} not found`);
      }
      return {
        jobId: id,
        tags,
        messageSent: tags.includes("message_sent"),
        title: job.title,
        company: job.company,
        url: job.url,
        salary: job.salary ?? undefined,
        matched: match !== undefined,
        required: groups && metCount(groups.required),
        preferred: groups && metCount(groups.preferred),
        classifiers: await readClassifierResults(store, resumeId, id),
      };
    }),
  );
}

/** The resume–job match with its references resolved, or null while the job is not matched. */
export async function loadJobMatch(
  store: MatchStore,
  resumeId: string,
  jobId: string,
): Promise<ResumeJobMatch | null> {
  const match = await store.getMatch(resumeId, jobId);
  if (!match) return null;
  const job = requireStructured(await requireJob(store, jobId));
  const resume = await store.getStructuredVariant(resumeId);
  if (resume === undefined) {
    throw new Error(`Structured variant ${resumeId} not found`);
  }
  return resolveMatch(match, job, resume);
}

async function requireJob(store: MatchStore, jobId: string): Promise<Job> {
  const job = await store.getJob(jobId);
  if (job === undefined) {
    throw new Error(`Job ${jobId} not found`);
  }
  return job;
}

function requireStructured(job: Job): StructuredJob {
  if (job.structured === null) {
    throw new Error(`Structured job ${job.id} not found`);
  }
  return job.structured;
}

/** The store's jobs, newest `datePosted` first, then by id. */
async function orderedJobs(store: MatchStore): Promise<Job[]> {
  const jobs = await Promise.all((await store.listJobs()).map((id) => requireJob(store, id)));
  return jobs.sort((a, b) => b.datePosted.localeCompare(a.datePosted) || a.id.localeCompare(b.id));
}

function resolveMatch(
  match: MatchResult,
  job: StructuredJob,
  resume: StructuredVariant,
): ResumeJobMatch {
  const resumeLines = new Map<string, string>(resume.lines.map(({ id, text }) => [id, text]));
  const resolve = (
    criterionAssessment: CriterionAssessment,
    criterion: JobCriterion,
  ): ResolvedCriterionAssessment => ({
    criterionId: criterionAssessment.criterionId,
    criterion: criterion.description,
    assessment: criterionAssessment.assessment,
    jobEvidence: criterion.evidenceIds.map((id) => ({ id, quote: job.evidence[id]?.quote })),
    resumeEvidence: criterionAssessment.resumeEvidenceIds.map((id) => ({
      id,
      quote: resumeLines.get(id),
    })),
    reason: criterionAssessment.reason,
    followUpQuestion: criterionAssessment.followUpQuestion,
  });
  const groups = groupMatch(match, job);
  return {
    required: groups.required.map(({ match, criterion }) => resolve(match, criterion)),
    preferred: groups.preferred.map(({ match, criterion }) => resolve(match, criterion)),
  };
}

interface MatchedCriterion {
  match: CriterionAssessment;
  criterion: JobCriterion;
}

function groupMatch(match: MatchResult, job: StructuredJob) {
  const criterions = new Map(job.criterions.map((criterion) => [criterion.id, criterion]));
  const groups: Record<JobCriterion["importance"], MatchedCriterion[]> = {
    required: [],
    preferred: [],
  };
  for (const criterionAssessment of match.matches) {
    const criterion = criterions.get(criterionAssessment.criterionId);
    if (criterion) groups[criterion.importance].push({ match: criterionAssessment, criterion });
  }
  return groups;
}

function metCount(groups: MatchedCriterion[]): MetCount {
  const met = groups.filter(({ match }) => match.assessment === "met").length;
  return { met, total: groups.length };
}
