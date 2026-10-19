/**
 * Match store use cases: candidates matched and classified against jobs, keyed by their metadata
 * ids. The store holds `candidates/<candidateId>/{resume.md,candidate.json}`,
 * `jobs/<jobId>/{job.md,job.json,<job classifier>.json}` and
 * `matches/<candidateId>/<jobId>/{match.json,cv-relevance.json}`, ids percent-encoded. Derived
 * files are built when missing and never checked for freshness; delete one to rebuild it.
 *
 * @packageDocumentation
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { parseMarkdownWithMeta } from "@/lib/markdown";
import { type ClassifierId, type ClassifierResult, classify } from "@/packages/classify";
import type { MatchStore } from "@/packages/match-store";
import {
  type Assessment,
  type CriterionMatch,
  type MatchResult,
  matchCandidateToJob,
} from "@/packages/matching";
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
  jobSalarySchema,
  type StructuredJob,
} from "@/packages/structured-job";

/** Met count out of all criterions of one importance in a match.json. */
export interface MetCount {
  met: number;
  total: number;
}

/** Job fields shared by list rows and job details. */
interface CandidateJobFields {
  /** Job id from job.md metadata, e.g. "djinni:853533". */
  jobId: string;
  /** Manual job tags shared by all candidates. */
  tags: string[];
  /** Whether the shared message_sent job tag is set. */
  messageSent: boolean;
  title?: string;
}

/** One row of a candidate's job list. */
export interface JobSummary extends CandidateJobFields {
  company?: string;
  salary?: JobSalary;
  /** Whether a match.json exists for the candidate and job. */
  matched: boolean;
  /** Absent while the job is not matched yet. */
  required?: MetCount;
  preferred?: MetCount;
  /** Classifier scores present for the job and candidate. */
  scores: Partial<Record<ClassifierId, number>>;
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

/** One job for a candidate, with its position in the job list for previous/next navigation. */
export interface CandidateJob extends CandidateJobFields {
  url?: string;
  /** 0-based index in the job list, newest posting first. */
  index: number;
  total: number;
  /** Jobs already matched against the candidate. */
  matchedJobs: number;
  previousJobId?: string;
  nextJobId?: string;
  /** Absent while the job is not matched yet. */
  match?: CandidateJobMatch;
  /** Classifier results present for the job and candidate. */
  classifiers: Partial<Record<ClassifierId, ClassifierResult>>;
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
    const document = requireStored(await store.getJobDocument(jobId), `job document ${jobId}`);
    job = await extractJobCriterions({
      markdown: document.markdown,
      metadata: jobMetadataSchema.parse(document.metadata),
    });
    await store.saveStructuredJob(job);
  }
  if (!(await store.getMatch(candidateId, jobId))) {
    const candidate = requireStored(
      await store.getStructuredCandidate(candidateId),
      `structured candidate ${candidateId}`,
    );
    await store.saveMatch(await matchCandidateToJob(candidate, job));
  }
}

/**
 * Runs one classifier. Job classifiers write to the job, shared by all candidates; cv-relevance
 * writes to the candidate–job pair.
 */
export async function classifyJob(
  store: MatchStore,
  candidateId: string,
  jobId: string,
  classifier: ClassifierId,
): Promise<void> {
  const jobDescription = requireStored(await store.getJobDocument(jobId), `job document ${jobId}`);
  switch (classifier) {
    case "professionalism-aspects":
    case "professionalism":
      await store.saveJobClassifier(jobId, await classify({ classifier, jobDescription }));
      return;
    case "cv-relevance": {
      const resume = requireStored(
        await store.getCandidateDocument(candidateId),
        `candidate document ${candidateId}`,
      );
      const result = await classify({ classifier, jobDescription, resume });
      await store.saveCvRelevance(candidateId, jobId, result);
      return;
    }
  }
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
      const results = await readClassifierResults(store, candidateId, id);
      return {
        ...(await jobFields(store, id, metadata)),
        company: typeof metadata.company === "string" ? metadata.company : undefined,
        // Other job sources may write no or a differently shaped salary; show none then.
        salary: jobSalarySchema.safeParse(metadata.salary).data,
        matched: match !== undefined,
        required: groups && metCount(groups.required),
        preferred: groups && metCount(groups.preferred),
        scores: Object.fromEntries(
          Object.entries(results).map(([classifier, result]) => [classifier, result.score]),
        ),
      };
    }),
  );
}

/** Loads one job for a candidate; matching may still be in progress. */
export async function loadCandidateJob(
  store: MatchStore,
  candidateId: string,
  jobId: string,
): Promise<CandidateJob> {
  const ordered = await orderedJobs(store);
  const jobs = ordered.map(({ id }) => id);
  const index = jobs.indexOf(jobId);
  const entry = ordered[index];
  if (!entry) throw new Error(`Store has no job ${jobId}`);
  let matchedJobs = 0;
  for (const id of jobs) if (await store.getMatch(candidateId, id)) matchedJobs++;
  const result = await store.getMatch(candidateId, jobId);
  const match = result
    ? resolveMatch(
        result,
        await requireJob(store, jobId),
        requireStored(
          await store.getStructuredCandidate(candidateId),
          `structured candidate ${candidateId}`,
        ),
      )
    : undefined;
  return {
    ...(await jobFields(store, jobId, entry.metadata)),
    url: typeof entry.metadata.url === "string" ? entry.metadata.url : undefined,
    index,
    total: jobs.length,
    matchedJobs,
    previousJobId: jobs[index - 1],
    nextJobId: jobs[index + 1],
    match,
    classifiers: await readClassifierResults(store, candidateId, jobId),
  };
}

async function jobFields(
  store: MatchStore,
  jobId: string,
  metadata: Record<string, unknown>,
): Promise<CandidateJobFields> {
  const tags = requireStored(await store.getJobTags(jobId), `job tags ${jobId}`);
  return {
    jobId,
    tags,
    messageSent: tags.includes("message_sent"),
    title: typeof metadata.title === "string" ? metadata.title : undefined,
  };
}

async function requireJob(store: MatchStore, jobId: string): Promise<StructuredJob> {
  return requireStored(await store.getStructuredJob(jobId), `structured job ${jobId}`);
}

/** The store's jobs with their job.md metadata, newest `datePosted` first, then by id. */
async function orderedJobs(store: MatchStore) {
  const jobs = await Promise.all(
    (await store.listJobs()).map(async (id) => ({
      id,
      metadata: requireStored(await store.getJobDocument(id), `job document ${id}`).metadata,
    })),
  );
  const posted = (metadata: Record<string, unknown>) =>
    typeof metadata.datePosted === "string" ? metadata.datePosted : "";
  return jobs.sort(
    (a, b) => posted(b.metadata).localeCompare(posted(a.metadata)) || a.id.localeCompare(b.id),
  );
}

async function readClassifierResults(
  store: MatchStore,
  candidateId: string,
  jobId: string,
): Promise<CandidateJob["classifiers"]> {
  const [aspects, overall, cvRelevance] = await Promise.all([
    store.getJobClassifier(jobId, "professionalism-aspects"),
    store.getJobClassifier(jobId, "professionalism"),
    store.getCvRelevance(candidateId, jobId),
  ]);
  return {
    ...(aspects && { "professionalism-aspects": aspects }),
    ...(overall && { professionalism: overall }),
    ...(cvRelevance && { "cv-relevance": cvRelevance }),
  };
}

function requireStored<T>(value: T | undefined, description: string): T {
  if (value === undefined) throw new Error(`Match store is missing ${description}`);
  return value;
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
