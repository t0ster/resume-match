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
import {
  type CandidateResume,
  candidateMetadataSchema,
  extractCandidateResume,
} from "@/packages/candidate-resume";
import { type ClassifierId, type ClassifierResult, classify } from "@/packages/classify";
import { type MatchResult, matchCandidateToJob } from "@/packages/matching";
import {
  extractJobCriterions,
  type JobSalary,
  jobMetadataSchema,
  jobSalarySchema,
  type StructuredJob,
} from "@/packages/structured-job";

import { type MatchStore, openMatchStore } from "./lib/match-store";

/** Met count out of all criterions of one importance in a match.json. */
export interface MetCount {
  met: number;
  total: number;
}

/** One row of a candidate's job list. */
export interface JobSummary {
  /** Job id from job.md metadata, e.g. "djinni:853533". */
  job: string;
  title?: string;
  company?: string;
  salary?: JobSalary;
  /** Absent while the job is not matched yet. */
  required?: MetCount;
  preferred?: MetCount;
  /** Classifier scores present for the job and candidate. */
  scores: Partial<Record<ClassifierId, number>>;
}

/** One job for a candidate, with its position in the job list for previous/next navigation. */
export interface CandidateJob {
  /** Job id from job.md metadata, e.g. "djinni:853533". */
  job: string;
  title?: string;
  url?: string;
  /** 0-based index in the job list, newest posting first. */
  index: number;
  total: number;
  /** Jobs already matched against the candidate. */
  matched: number;
  previous?: string;
  next?: string;
  /** Absent while the job is not matched yet. */
  match?: {
    result: MatchResult;
    job: StructuredJob;
    candidate: CandidateResume;
  };
  /** Classifier results present for the job and candidate. */
  classifiers: Partial<Record<ClassifierId, ClassifierResult>>;
}

/** Inputs of {@link importToMatchStore}. */
export interface ImportToMatchStoreInput {
  /** Folder of job Markdown files, each with a metadata `id`. */
  jobsDir: string;
  /** Resume Markdown with a metadata `id`. */
  resumePath: string;
  /** Match store to create or update. */
  store: string;
  /** Month that current resume roles run to, "YYYY-MM"; used only when candidate.json is built. */
  asOf: string;
}

/**
 * Copies a resume and every job Markdown file into the store under their metadata ids, then
 * builds the candidate's candidate.json when missing. Safe to rerun: inputs are overwritten and
 * an existing candidate.json is kept. Rejects files without an id and duplicate job ids.
 */
export async function importToMatchStore(
  input: ImportToMatchStoreInput,
): Promise<{ candidateId: string; jobIds: string[] }> {
  const store = openMatchStore(input.store);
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
  // Copy inputs before any LLM call, so an interrupted import lists all its jobs.
  await store.candidate(candidateId).copyIn(input.resumePath);
  for (const [id, path] of jobFiles) await store.job(id).copyIn(path);

  const candidateFolder = store.candidate(candidateId);
  if (!(await candidateFolder.has("candidate"))) {
    const { markdown, metadata } = await candidateFolder.read("resume");
    const candidate = await extractCandidateResume({
      resume: { markdown, metadata: candidateMetadataSchema.parse(metadata) },
      asOf: input.asOf,
    });
    await candidateFolder.write("candidate", candidate);
  }
  return { candidateId, jobIds: [...jobFiles.keys()] };
}

/** Builds a job's job.json, then the candidate–job match.json, each only when missing. */
export async function matchJob(path: string, candidateId: string, jobId: string): Promise<void> {
  const store = openMatchStore(path);
  const job = store.job(jobId);
  if (!(await job.has("structuredJob"))) {
    const document = await job.read("jobDescription");
    const structuredJob = await extractJobCriterions({
      markdown: document.markdown,
      metadata: jobMetadataSchema.parse(document.metadata),
    });
    await job.write("structuredJob", structuredJob);
  }
  const match = store.match(candidateId, jobId);
  if (!(await match.has("match"))) {
    const [candidate, structuredJob] = await Promise.all([
      store.candidate(candidateId).read("candidate"),
      job.read("structuredJob"),
    ]);
    await match.write("match", await matchCandidateToJob(candidate, structuredJob));
  }
}

/**
 * Runs one classifier. Job classifiers write to the job, shared by all candidates; cv-relevance
 * writes to the candidate–job pair.
 */
export async function classifyJob(
  path: string,
  candidateId: string,
  jobId: string,
  classifier: ClassifierId,
): Promise<void> {
  const store = openMatchStore(path);
  const job = store.job(jobId);
  const jobDescription = await job.read("jobDescription");
  switch (classifier) {
    case "professionalism-aspects":
    case "professionalism":
      await job.write(classifier, await classify({ classifier, jobDescription }));
      return;
    case "cv-relevance": {
      const resume = await store.candidate(candidateId).read("resume");
      const result = await classify({ classifier, jobDescription, resume });
      await store.match(candidateId, jobId).write(classifier, result);
      return;
    }
  }
}

/** Ids of the store's candidates, sorted. */
export function listCandidates(path: string): Promise<string[]> {
  return openMatchStore(path).candidates();
}

/** Every job of the store for one candidate, newest posting first. */
export async function listCandidateJobs(path: string, candidateId: string): Promise<JobSummary[]> {
  const store = openMatchStore(path);
  return Promise.all(
    (await orderedJobs(store)).map(async ({ id, metadata }): Promise<JobSummary> => {
      const match = await store.match(candidateId, id).readIfExists("match");
      const job = match ? await store.job(id).read("structuredJob") : undefined;
      const results = await readClassifierResults(store, candidateId, id);
      return {
        job: id,
        title: typeof metadata.title === "string" ? metadata.title : undefined,
        company: typeof metadata.company === "string" ? metadata.company : undefined,
        // Other job sources may write no or a differently shaped salary; show none then.
        salary: jobSalarySchema.safeParse(metadata.salary).data,
        required: match && job && metCount(match, job, "required"),
        preferred: match && job && metCount(match, job, "preferred"),
        scores: Object.fromEntries(
          Object.entries(results).map(([classifier, result]) => [classifier, result.score]),
        ),
      };
    }),
  );
}

/** Loads one job for a candidate; matching may still be in progress. */
export async function loadCandidateJob(
  path: string,
  candidateId: string,
  jobId: string,
): Promise<CandidateJob> {
  const store = openMatchStore(path);
  const ordered = await orderedJobs(store);
  const jobs = ordered.map(({ id }) => id);
  const index = jobs.indexOf(jobId);
  const entry = ordered[index];
  if (!entry) throw new Error(`Store has no job ${jobId}`);
  let matched = 0;
  for (const id of jobs) if (await store.match(candidateId, id).has("match")) matched++;
  const result = await store.match(candidateId, jobId).readIfExists("match");
  const match = result
    ? {
        result,
        job: await store.job(jobId).read("structuredJob"),
        candidate: await store.candidate(candidateId).read("candidate"),
      }
    : undefined;
  return {
    job: jobId,
    title: typeof entry.metadata.title === "string" ? entry.metadata.title : undefined,
    url: typeof entry.metadata.url === "string" ? entry.metadata.url : undefined,
    index,
    total: jobs.length,
    matched,
    previous: jobs[index - 1],
    next: jobs[index + 1],
    match,
    classifiers: await readClassifierResults(store, candidateId, jobId),
  };
}

/** The store's jobs with their job.md metadata, newest `datePosted` first, then by id. */
async function orderedJobs(store: MatchStore) {
  const jobs = await Promise.all(
    (await store.jobs()).map(async (id) => ({
      id,
      metadata: (await store.job(id).read("jobDescription")).metadata,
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
  const job = store.job(jobId);
  const [aspects, overall, cvRelevance] = await Promise.all([
    job.readIfExists("professionalism-aspects"),
    job.readIfExists("professionalism"),
    store.match(candidateId, jobId).readIfExists("cv-relevance"),
  ]);
  return {
    ...(aspects && { "professionalism-aspects": aspects }),
    ...(overall && { professionalism: overall }),
    ...(cvRelevance && { "cv-relevance": cvRelevance }),
  };
}

function metCount(
  match: MatchResult,
  job: StructuredJob,
  importance: "required" | "preferred",
): MetCount {
  const criterions = new Map(job.criterions.map((criterion) => [criterion.id, criterion]));
  const matches = match.matches.filter(
    ({ criterionId }) => criterions.get(criterionId)?.importance === importance,
  );
  const met = matches.filter(({ assessment }) => assessment === "met").length;
  return { met, total: matches.length };
}
