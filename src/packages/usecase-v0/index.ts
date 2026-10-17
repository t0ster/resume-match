/**
 * Match folder use cases: one resume matched and classified against a folder of jobs, stored as
 * `<folder>/{resume.md,candidate.json}` plus one `<folder>/<job>/` per job with `job.md`,
 * `job.json`, `match.json` and `<classifier>.json`. Derived files are rebuilt only when stale.
 *
 * @packageDocumentation
 */
import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";

import { z } from "zod";

import { extractCandidateResume } from "@/packages/candidate-resume";
import {
  type ClassifierId,
  type ClassifierResult,
  classifierIds,
  classify,
} from "@/packages/classify";
import { type MatchResult, matchCandidateToJob } from "@/packages/matching";
import { extractJobCriterions, jobMetadataSchema } from "@/packages/structured-job";

import { type JobFolder, openMatchFolder } from "./lib/match-folder";

export type { MatchResult } from "@/packages/matching";
export type Assessment = MatchResult["matches"][number]["assessment"];

export type { ClassifierId, ClassifierResult } from "@/packages/classify";

/** Met count out of all criterions of one importance in a match.json. */
export interface MetCount {
  met: number;
  total: number;
}

/**
 * job.md `salary` as the Djinni crawler writes it: a published range, or, when unpublished,
 * Djinni's level relative to other Djinni jobs (1 below average … 4 top range).
 */
const salarySchema = z.union([
  z.object({
    min: z.number(),
    max: z.number(),
    consideredMax: z.number().optional(),
    currency: z.string(),
    period: z.enum(["HOUR", "DAY", "WEEK", "MONTH", "YEAR"]),
  }),
  z.object({ level: z.number(), maxLevel: z.number() }),
]);
export type Salary = z.infer<typeof salarySchema>;

/** One row of the folder's job list. */
export interface FolderJobSummary {
  job: string;
  title?: string;
  company?: string;
  salary?: Salary;
  /** Absent while the job is not matched yet. */
  required?: MetCount;
  preferred?: MetCount;
  /** Classifier scores present in the job folder. */
  scores: Partial<Record<ClassifierId, number>>;
}

/** One job of the folder, with its position for previous/next navigation. */
export interface FolderJob {
  /** Job folder name, e.g. "0005-creatio-developer-angular-net". */
  job: string;
  /** 0-based index among job folders, i.e. subfolders with a job.md. */
  index: number;
  total: number;
  /** Job folders that already have a match.json. */
  matched: number;
  previous?: string;
  next?: string;
  /** Absent while the job is not matched yet. */
  match?: MatchResult;
  /** Classifier results present in the job folder. */
  classifiers: Partial<Record<ClassifierId, ClassifierResult>>;
}

/** Inputs of {@link createMatchFolder}. */
export interface CreateMatchFolderInput {
  /** Folder of job Markdown files; each `<slug>.md` gets the job folder `<folder>/<slug>/`. */
  jobsDir: string;
  resumePath: string;
  /** Match folder to create or update. */
  folder: string;
  /** Month that current resume roles run to, "YYYY-MM". */
  asOf: string;
}

/**
 * Creates or updates a match folder: copies in the resume and every job Markdown file, then
 * builds candidate.json. Safe to rerun; only changed inputs are copied and rebuilt. Returns
 * the folder's job names.
 */
export async function createMatchFolder(input: CreateMatchFolderInput): Promise<string[]> {
  const folder = openMatchFolder(input.folder);
  const jobs = (await readdir(input.jobsDir))
    .filter((name) => name.endsWith(".md"))
    .map((name) => basename(name, ".md"))
    .sort();
  // Copy inputs before any LLM call, so an interrupted run's folder lists all its jobs.
  await folder.copyIn("resume", input.resumePath);
  for (const job of jobs) {
    await folder.job(job).copyIn("jobDescription", join(input.jobsDir, `${job}.md`));
  }
  if (await folder.isStale("candidate")) {
    const resume = await folder.read("resume");
    await folder.write("candidate", await extractCandidateResume({ resume, asOf: input.asOf }));
  }
  return jobs;
}

/** Builds a job's stale job.json and match.json against the folder's candidate.json. */
export async function matchFolderJob(path: string, job: string): Promise<void> {
  const folder = openMatchFolder(path);
  const jobFolder = folder.job(job);
  if (await jobFolder.isStale("structuredJob")) {
    const document = await jobFolder.read("jobDescription");
    const structuredJob = await extractJobCriterions({
      markdown: document.markdown,
      metadata: jobMetadataSchema.parse(document.metadata),
    });
    await jobFolder.write("structuredJob", structuredJob);
  }
  if (await jobFolder.isStale("match")) {
    const [candidate, structuredJob] = await Promise.all([
      folder.read("candidate"),
      jobFolder.read("structuredJob"),
    ]);
    await jobFolder.write("match", await matchCandidateToJob(candidate, structuredJob));
  }
}

/** Runs one classifier on a job and writes `<job>/<classifier>.json`. */
export async function classifyFolderJob(
  path: string,
  job: string,
  classifier: ClassifierId,
): Promise<void> {
  const folder = openMatchFolder(path);
  const jobFolder = folder.job(job);
  const result = await classify({
    classifier,
    jobDescription: await jobFolder.read("jobDescription"),
    resume: await folder.read("resume"),
  });
  await jobFolder.write(classifier, result);
}

/** Lists every job of the folder with its classifier scores and met counts. */
export async function listFolderJobs(path: string): Promise<FolderJobSummary[]> {
  const folder = openMatchFolder(path);
  return Promise.all(
    (await folder.jobs()).map(async (job): Promise<FolderJobSummary> => {
      const jobFolder = folder.job(job);
      const { metadata } = await jobFolder.read("jobDescription");
      const match = await jobFolder.readIfExists("match");
      const results = await readClassifierResults(jobFolder);
      return {
        job,
        title: typeof metadata.title === "string" ? metadata.title : undefined,
        company: typeof metadata.company === "string" ? metadata.company : undefined,
        // Other job sources may write no or a differently shaped salary; show none then.
        salary: salarySchema.safeParse(metadata.salary).data,
        required: match && metCount(match, "required"),
        preferred: match && metCount(match, "preferred"),
        scores: Object.fromEntries(
          Object.entries(results).map(([id, result]) => [id, result.score]),
        ),
      };
    }),
  );
}

/** Loads one job of the folder; the folder may still be in progress. */
export async function loadFolderJob(path: string, job: string): Promise<FolderJob> {
  const folder = openMatchFolder(path);
  const jobs = await folder.jobs();
  let matched = 0;
  for (const name of jobs) if (await folder.job(name).has("match")) matched++;
  const index = jobs.indexOf(job);
  if (index === -1) throw new Error(`Folder has no job folder with job.md: ${job}`);
  const jobFolder = folder.job(job);
  return {
    job,
    index,
    total: jobs.length,
    matched,
    previous: jobs[index - 1],
    next: jobs[index + 1],
    match: await jobFolder.readIfExists("match"),
    classifiers: await readClassifierResults(jobFolder),
  };
}

async function readClassifierResults(jobFolder: JobFolder): Promise<FolderJob["classifiers"]> {
  const results: FolderJob["classifiers"] = {};
  for (const id of classifierIds) {
    const result = await jobFolder.readIfExists(id);
    if (!result) continue;
    // Files written before results carried `classifier` lack it; the file name is the classifier.
    // SAFETY: `<job>/<id>.json` holds the result of classifier `id`.
    results[id] = { ...result, classifier: id } as ClassifierResult;
  }
  return results;
}

function metCount(match: MatchResult, importance: "required" | "preferred"): MetCount {
  const matches = match.matches.filter(
    ({ criterionId }) => match.criterions[criterionId]?.importance === importance,
  );
  const met = matches.filter(({ assessment }) => assessment === "met").length;
  return { met, total: matches.length };
}
