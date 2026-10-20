/**
 * Match store use cases: candidates matched and classified against jobs, keyed by their metadata
 * ids. The store holds `candidates/<candidateId>/{resume.md,candidate.json}`,
 * `jobs/<jobId>/{job.md,job.json,<job classifier>.json}` and
 * `matches/<candidateId>/<jobId>/{match.json,<candidate–job classifier>.json}`, ids percent-encoded. Derived
 * files are built when missing and never checked for freshness; delete one to rebuild it.
 *
 * @packageDocumentation
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { parseMarkdownWithMeta } from "@/lib/markdown";
import type { ClassifierId, ClassifierResult } from "@/packages/classify";
import type { MatchStore } from "@/packages/match-store";
import {
  type Assessment,
  type CriterionMatch,
  type MatchResult,
  matchCandidateToJob,
} from "@/packages/matching-core";
import {
  type CandidateResume,
  candidateMetadataSchema,
  extractCandidateResume,
} from "@/packages/structured-candidate";
import {
  extractJobCriterions,
  type JobCriterion,
  type JobSalary,
  jobMetadataSchema,
  type StructuredJob,
} from "@/packages/structured-job";

import { readClassifierResults } from "./lib/classifiers";

export { runAllClassifiers, runClassifier } from "./lib/classifiers";

/** Met count out of all criterions of one importance in a match.json. */
export interface MetCount {
  met: number;
  total: number;
}

/** One job of a candidate's job list, with its classifier results and match status. */
export interface JobSummary {
  /** Job id from job.md metadata, e.g. "djinni:853533". */
  jobId: string;
  /** Manual job tags shared by all candidates. */
  tags: string[];
  /** Whether the shared message_sent job tag is set. */
  messageSent: boolean;
  title: string;
  company: string;
  /** Job posting page. */
  url: string;
  salary?: JobSalary;
  /** Whether a match.json exists for the candidate and job. */
  matched: boolean;
  /** Absent while the job is not matched yet. */
  required?: MetCount;
  preferred?: MetCount;
  /** Classifier results present for the job and candidate. */
  classifiers: Partial<Record<ClassifierId, ClassifierResult>>;
}

/** Quoted evidence; quote is absent when a stored reference no longer resolves. */
export interface EvidenceQuote {
  id: string;
  quote?: string;
}

/** One criterion assessment with its job and resume evidence resolved. */
export interface CriterionAssessment {
  criterionId: string;
  criterion: string;
  assessment: Assessment;
  jobEvidence: EvidenceQuote[];
  candidateEvidence: EvidenceQuote[];
  reason: string;
  followUpQuestion?: string;
}

/** A match grouped by criterion importance; unresolved criterion ids are omitted. */
export interface CandidateJobMatch {
  required: CriterionAssessment[];
  preferred: CriterionAssessment[];
}

/** Inputs of {@link importToMatchStore}. */
export interface ImportToMatchStoreInput {
  /** Folder of job Markdown files, each with a metadata `id`. */
  jobsDir: string;
  /** Resume Markdown with a metadata `id`. */
  resumePath: string;
  /** Storage implementation to create or update. */
  store: MatchStore;
  /** Month that current resume roles run to, "YYYY-MM"; used only when candidate.json is built. */
  asOf: string;
}

/**
 * Saves a resume and every job Markdown document in the store under their metadata ids, then
 * builds the candidate's candidate.json when missing. Safe to rerun: inputs are overwritten and
 * an existing candidate.json is kept. Rejects files without an id and duplicate job ids.
 */
export async function importToMatchStore(
  input: ImportToMatchStoreInput,
): Promise<{ candidateId: string; jobIds: string[] }> {
  const store = input.store;
  const resumeDocument = parseMarkdownWithMeta(await readFile(input.resumePath, "utf8"));
  const candidateId = candidateMetadataSchema.parse(resumeDocument.metadata).id;
  const jobFiles = new Map<string, string>();
  for (const name of (await readdir(input.jobsDir)).filter((n) => n.endsWith(".md")).sort()) {
    const path = join(input.jobsDir, name);
    const { id } = jobMetadataSchema.parse(
      parseMarkdownWithMeta(await readFile(path, "utf8")).metadata,
    );
    const other = jobFiles.get(id);
    if (other) throw new Error(`Job id ${id} is in both ${other} and ${path}`);
    jobFiles.set(id, path);
  }
  // Save inputs before any LLM call, so an interrupted import lists all its jobs.
  const resume = {
    markdown: resumeDocument.markdown,
    metadata: candidateMetadataSchema.parse(resumeDocument.metadata),
  };
  await store.saveCandidateDocument(resume);
  for (const path of jobFiles.values()) {
    const document = parseMarkdownWithMeta(await readFile(path, "utf8"));
    await store.saveJobDocument({
      markdown: document.markdown,
      metadata: { ...document.metadata, ...jobMetadataSchema.parse(document.metadata) },
    });
  }

  if (!(await store.getStructuredCandidate(candidateId))) {
    const candidate = await extractCandidateResume({
      resume,
      asOf: input.asOf,
    });
    await store.saveStructuredCandidate(candidate);
  }
  return { candidateId, jobIds: [...jobFiles.keys()] };
}

/** Builds a job's job.json, then the candidate–job match.json, each only when missing. */
export async function matchJob(
  store: MatchStore,
  candidateId: string,
  jobId: string,
): Promise<void> {
  let job = await store.getStructuredJob(jobId);
  if (!job) {
    job = await extractStoredJob(store, jobId);
    await store.saveStructuredJob(job);
  }
  if (!(await store.getMatch(candidateId, jobId))) {
    await store.saveMatch(await matchStoredCandidate(store, candidateId, job));
  }
}

/**
 * Rebuilds a job's job.json and the candidate–job match.json, overwriting both. Criterion ids are
 * regenerated, so other candidates' stored matches for the job reference ids job.json no longer has.
 */
export async function rematchJob(
  store: MatchStore,
  candidateId: string,
  jobId: string,
): Promise<void> {
  const job = await extractStoredJob(store, jobId);
  await store.saveStructuredJob(job);
  await store.saveMatch(await matchStoredCandidate(store, candidateId, job));
}

async function extractStoredJob(store: MatchStore, jobId: string): Promise<StructuredJob> {
  const document = await store.getJobDocument(jobId);
  if (document === undefined) {
    throw new Error(`Job document ${jobId} not found`);
  }
  return extractJobCriterions({
    markdown: document.markdown,
    metadata: jobMetadataSchema.parse(document.metadata),
  });
}

async function matchStoredCandidate(
  store: MatchStore,
  candidateId: string,
  job: StructuredJob,
): Promise<MatchResult> {
  const candidate = await store.getStructuredCandidate(candidateId);
  if (candidate === undefined) {
    throw new Error(`Structured candidate ${candidateId} not found`);
  }
  return matchCandidateToJob(candidate, job);
}

/** Ids of the store's candidates, sorted. */
export function listCandidates(store: MatchStore): Promise<string[]> {
  return store.listCandidates();
}

/** Sets the shared message_sent job tag idempotently, preserving all other tags. */
export function setJobMessageSent(
  store: MatchStore,
  jobId: string,
  { sent }: { sent: boolean },
): Promise<void> {
  return sent ? store.addJobTag(jobId, "message_sent") : store.removeJobTag(jobId, "message_sent");
}

/** Every job of the store for one candidate, newest posting first. */
export async function listCandidateJobs(
  store: MatchStore,
  candidateId: string,
): Promise<JobSummary[]> {
  return Promise.all(
    (await orderedJobs(store)).map(async ({ id, metadata }): Promise<JobSummary> => {
      const match = await store.getMatch(candidateId, id);
      const groups = match && groupMatch(match, await requireJob(store, id));
      const tags = await store.getJobTags(id);
      if (tags === undefined) {
        throw new Error(`Job tags ${id} not found`);
      }
      return {
        jobId: id,
        tags,
        messageSent: tags.includes("message_sent"),
        title: metadata.title,
        company: metadata.company,
        url: metadata.url,
        salary: metadata.salary,
        matched: match !== undefined,
        required: groups && metCount(groups.required),
        preferred: groups && metCount(groups.preferred),
        classifiers: await readClassifierResults(store, candidateId, id),
      };
    }),
  );
}

/** The candidate–job match with its references resolved, or null while the job is not matched. */
export async function loadJobMatch(
  store: MatchStore,
  candidateId: string,
  jobId: string,
): Promise<CandidateJobMatch | null> {
  const match = await store.getMatch(candidateId, jobId);
  if (!match) return null;
  const job = await requireJob(store, jobId);
  const candidate = await store.getStructuredCandidate(candidateId);
  if (candidate === undefined) {
    throw new Error(`Structured candidate ${candidateId} not found`);
  }
  return resolveMatch(match, job, candidate);
}

async function requireJob(store: MatchStore, jobId: string): Promise<StructuredJob> {
  const job = await store.getStructuredJob(jobId);
  if (job === undefined) {
    throw new Error(`Structured job ${jobId} not found`);
  }
  return job;
}

/** The store's jobs with their job.md metadata, newest `datePosted` first, then by id. */
async function orderedJobs(store: MatchStore) {
  const jobs = await Promise.all(
    (await store.listJobs()).map(async (id) => {
      const document = await store.getJobDocument(id);
      if (document === undefined) {
        throw new Error(`Job document ${id} not found`);
      }
      return { id, metadata: document.metadata };
    }),
  );
  return jobs.sort(
    (a, b) =>
      b.metadata.datePosted.localeCompare(a.metadata.datePosted) || a.id.localeCompare(b.id),
  );
}

function resolveMatch(
  match: MatchResult,
  job: StructuredJob,
  candidate: CandidateResume,
): CandidateJobMatch {
  const candidateLines = new Map<string, string>(candidate.lines.map(({ id, text }) => [id, text]));
  const resolve = (
    criterionMatch: CriterionMatch,
    criterion: JobCriterion,
  ): CriterionAssessment => ({
    criterionId: criterionMatch.criterionId,
    criterion: criterion.description,
    assessment: criterionMatch.assessment,
    jobEvidence: criterion.evidenceIds.map((id) => ({ id, quote: job.evidence[id]?.quote })),
    candidateEvidence: criterionMatch.candidateEvidenceIds.map((id) => ({
      id,
      quote: candidateLines.get(id),
    })),
    reason: criterionMatch.reason,
    followUpQuestion: criterionMatch.followUpQuestion,
  });
  const groups = groupMatch(match, job);
  return {
    required: groups.required.map(({ match, criterion }) => resolve(match, criterion)),
    preferred: groups.preferred.map(({ match, criterion }) => resolve(match, criterion)),
  };
}

interface MatchedCriterion {
  match: CriterionMatch;
  criterion: JobCriterion;
}

function groupMatch(match: MatchResult, job: StructuredJob) {
  const criterions = new Map(job.criterions.map((criterion) => [criterion.id, criterion]));
  const groups: Record<JobCriterion["importance"], MatchedCriterion[]> = {
    required: [],
    preferred: [],
  };
  for (const criterionMatch of match.matches) {
    const criterion = criterions.get(criterionMatch.criterionId);
    if (criterion) groups[criterion.importance].push({ match: criterionMatch, criterion });
  }
  return groups;
}

function metCount(groups: MatchedCriterion[]): MetCount {
  const met = groups.filter(({ match }) => match.assessment === "met").length;
  return { met, total: groups.length };
}
