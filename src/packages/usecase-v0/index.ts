/**
 * Match folder use cases: one resume matched and classified against a folder of jobs, stored as
 * `<folder>/{resume.md,candidate.json}` plus one `<folder>/<job>/` per job with `job.md`,
 * `job.json`, `match.json` and `<classifier>.json`. Every derived file is rebuilt only when
 * missing or older than its inputs, like `make`.
 *
 * @packageDocumentation
 */
import { mkdir, readdir } from "node:fs/promises";
import { basename, join } from "node:path";

import { z } from "zod";

import { type CandidateResume, extractCandidateResume } from "@/packages/candidate-resume";
import {
  rateJobDescriptionProfessionalism,
  scoreCandidateJobMatch,
  scoreJobDescriptionProfessionalism,
} from "@/packages/classify";
import { type MatchResult as PackageMatchResult, matchCandidateToJob } from "@/packages/matching";
import {
  extractJobCriterions,
  jobMetadataSchema,
  type StructuredJob,
} from "@/packages/structured-job";

import {
  copyIfStale,
  exists,
  isStale,
  jobFolderPaths,
  listJobFolders,
  matchFolderPaths,
  readJson,
  readMarkdown,
  writeJsonAtomically,
} from "./lib/folder";

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** A match.json file: the matching package's result, with metadata typed as the JSON it is. */
export type MatchResult = Omit<PackageMatchResult, "jobMetadata" | "candidateMetadata"> & {
  jobMetadata: { id: string } & { [key: string]: Json };
  candidateMetadata: { [key: string]: Json };
};
export type Assessment = MatchResult["matches"][number]["assessment"];

/** Classifiers runnable per job; each writes `<job>/<id>.json`. */
export const classifierIds = [
  "professionalism-aspects",
  "professionalism",
  "cv-relevance",
] as const;
export type ClassifierId = (typeof classifierIds)[number];

/** Content of `<job>/<classifier>.json`: a 0–1 score, plus per-aspect scores when rated. */
export interface ClassifierResult {
  score: number;
  aspects?: Record<string, { score: number }>;
}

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

/** Inputs of {@link matchJobsFolder}. */
export interface MatchJobsFolderInput {
  /** Folder of job Markdown files; each `<slug>.md` gets the job folder `<folder>/<slug>/`. */
  jobsDir: string;
  resumePath: string;
  /** Match folder to create or update. */
  folder: string;
  /** Month that current resume roles run to, "YYYY-MM". */
  asOf: string;
  /** Jobs matched in parallel. */
  concurrency: number;
  /** Progress lines, e.g. `OK <job>` and `FAIL <job>: <error>`. */
  log?: (message: string) => void;
}

/**
 * Creates or updates a match folder from a resume and a folder of job Markdown files, then
 * matches every job. Reruns resume after failures. Returns the failed job count.
 */
export async function matchJobsFolder(input: MatchJobsFolderInput): Promise<number> {
  const { jobsDir, resumePath, folder, asOf, log = () => {} } = input;
  const jobs = (await readdir(jobsDir))
    .filter((name) => name.endsWith(".md"))
    .map((name) => basename(name, ".md"))
    .sort();
  const paths = matchFolderPaths(folder);
  await mkdir(folder, { recursive: true });
  // Copy inputs before any LLM call, so an interrupted run's folder lists all its jobs.
  await copyIfStale(resumePath, paths.resume);
  for (const job of jobs) {
    await copyIfStale(join(jobsDir, `${job}.md`), jobFolderPaths(folder, job).jobMarkdown);
  }

  if (await isStale(paths.candidate, [paths.resume])) {
    log(`Preparing candidate resume; reference month ${asOf}`);
    const candidate = await extractCandidateResume({
      resume: await readMarkdown(paths.resume),
      asOf,
    });
    await writeJsonAtomically(paths.candidate, candidate);
  }
  const candidate = await readJson<CandidateResume>(paths.candidate);

  let failures = 0;
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]!;
      try {
        await buildJobMatch(folder, job, candidate);
        log(`OK ${job}`);
      } catch (error) {
        failures++;
        log(`FAIL ${job}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: input.concurrency }, worker));
  log(`Done: ${jobs.length - failures} ok, ${failures} failed`);
  return failures;
}

/** Matches one job of the folder against its candidate.json, extracting job.json first. */
export async function matchFolderJob(folder: string, job: string): Promise<void> {
  const candidate = await readJson<CandidateResume>(matchFolderPaths(folder).candidate);
  await buildJobMatch(folder, job, candidate);
}

/** Runs one classifier on a job and writes `<job>/<classifier>.json`. */
export async function classifyFolderJob(
  folder: string,
  job: string,
  classifier: ClassifierId,
): Promise<void> {
  const paths = jobFolderPaths(folder, job);
  const jobDescription = await readMarkdown(paths.jobMarkdown);
  const run: Record<ClassifierId, () => Promise<ClassifierResult>> = {
    "professionalism-aspects": () => rateJobDescriptionProfessionalism(jobDescription),
    professionalism: async () => ({
      score: await scoreJobDescriptionProfessionalism(jobDescription),
    }),
    "cv-relevance": async () => ({
      score: await scoreCandidateJobMatch({
        resume: await readMarkdown(matchFolderPaths(folder).resume),
        jobDescription,
      }),
    }),
  };
  await writeJsonAtomically(paths.classifier(classifier), await run[classifier]());
}

/** Lists every job of the folder with its classifier scores and met counts. */
export async function listFolderJobs(folder: string): Promise<FolderJobSummary[]> {
  return Promise.all(
    (await listJobFolders(folder)).map(async (job): Promise<FolderJobSummary> => {
      const { metadata } = await readMarkdown(jobFolderPaths(folder, job).jobMarkdown);
      const match = await readMatch(folder, job);
      const results = await readClassifierResults(folder, job);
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
export async function loadFolderJob(folder: string, job: string): Promise<FolderJob> {
  const jobs = await listJobFolders(folder);
  let matched = 0;
  for (const name of jobs) if (await exists(jobFolderPaths(folder, name).match)) matched++;
  const index = jobs.indexOf(job);
  if (index === -1) throw new Error(`Folder has no job folder with job.md: ${job}`);
  return {
    job,
    index,
    total: jobs.length,
    matched,
    previous: jobs[index - 1],
    next: jobs[index + 1],
    match: await readMatch(folder, job),
    classifiers: await readClassifierResults(folder, job),
  };
}

/** Builds stale job.json and match.json of one job. */
async function buildJobMatch(
  folder: string,
  job: string,
  candidate: CandidateResume,
): Promise<void> {
  const paths = jobFolderPaths(folder, job);
  if (await isStale(paths.structuredJob, [paths.jobMarkdown])) {
    const document = await readMarkdown(paths.jobMarkdown);
    const structuredJob = await extractJobCriterions({
      markdown: document.markdown,
      metadata: jobMetadataSchema.parse(document.metadata),
    });
    await writeJsonAtomically(paths.structuredJob, structuredJob);
  }
  if (await isStale(paths.match, [paths.structuredJob, matchFolderPaths(folder).candidate])) {
    const structuredJob = await readJson<StructuredJob>(paths.structuredJob);
    await writeJsonAtomically(paths.match, await matchCandidateToJob(candidate, structuredJob));
  }
}

async function readMatch(folder: string, job: string): Promise<MatchResult | undefined> {
  const path = jobFolderPaths(folder, job).match;
  return (await exists(path)) ? readJson<MatchResult>(path) : undefined;
}

async function readClassifierResults(
  folder: string,
  job: string,
): Promise<FolderJob["classifiers"]> {
  const paths = jobFolderPaths(folder, job);
  const results: FolderJob["classifiers"] = {};
  for (const id of classifierIds) {
    if (await exists(paths.classifier(id))) results[id] = await readJson(paths.classifier(id));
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
