import { readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { type ClassifierId, type ClassifierResult, classifiers } from "#/lib/classifiers";
import { parseMarkdownWithMeta } from "@/lib/markdown";
import type { CandidateResume } from "@/packages/candidate-resume";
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

// Server functions over a `bun src/cli match` output folder: <path>/{resume.md,candidate.json}
// and one <path>/<job>/ per job with job.md, job.json, match.json and <classifier>.json files.
// Those files are written only by the CLI and these functions, so reads cast without validation.

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** A match.json file: the matching package's result, with metadata typed as the JSON it is. */
export type MatchResult = Omit<PackageMatchResult, "jobMetadata" | "candidateMetadata"> & {
  jobMetadata: { id: string } & { [key: string]: Json };
  candidateMetadata: { [key: string]: Json };
};
export type Assessment = MatchResult["matches"][number]["assessment"];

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

export type Outcome<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** Lists every job of the folder with its classifier scores and met counts. */
export const loadFolder = createServerFn({ method: "GET" })
  .validator(z.object({ path: z.string() }))
  .handler(({ data: { path } }) =>
    outcome(async () => {
      const exists = existsIn(path);
      return Promise.all(
        (await listJobs(path)).map(async (job): Promise<FolderJobSummary> => {
          const { metadata } = await readMarkdown(path, job, "job.md");
          const match = (await exists(job, "match.json"))
            ? await readJson<MatchResult>(path, job, "match.json")
            : undefined;
          const results = await readClassifiers(path, job);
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
    }),
  );

/** Loads one job of the folder; the folder may still be in progress. */
export const loadFolderJob = createServerFn({ method: "GET" })
  .validator(z.object({ path: z.string(), job: z.string() }))
  .handler(({ data: { path, job } }) =>
    outcome(async () => {
      const exists = existsIn(path);
      const jobs = await listJobs(path);
      let matched = 0;
      for (const name of jobs) if (await exists(name, "match.json")) matched++;
      const index = jobs.indexOf(job);
      const name = jobs[index];
      if (name === undefined) throw new Error(`Folder has no job folder with job.md: ${job}`);
      const results = await readClassifiers(path, name);
      return {
        job: name,
        index,
        total: jobs.length,
        matched,
        previous: jobs[index - 1],
        next: jobs[index + 1],
        match: (await exists(name, "match.json"))
          ? await readJson<MatchResult>(path, name, "match.json")
          : undefined,
        classifiers: results,
      } satisfies FolderJob;
    }),
  );

const jobInput = z.object({ path: z.string(), job: z.string().regex(/^[^/\\]+$/) });

/** Matches one job against the folder's candidate.json, extracting job.json first if missing. */
export const runMatch = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(({ data: { path, job } }) =>
    outcome(async () => {
      const candidate = await readJson<CandidateResume>(path, "candidate.json");
      let structuredJob = await readJson<StructuredJob>(path, job, "job.json").catch(
        () => undefined,
      );
      if (!structuredJob) {
        const document = await readMarkdown(path, job, "job.md");
        structuredJob = await extractJobCriterions({
          markdown: document.markdown,
          metadata: jobMetadataSchema.parse(document.metadata),
        });
        await writeJson(structuredJob, path, job, "job.json");
      }
      await writeJson(await matchCandidateToJob(candidate, structuredJob), path, job, "match.json");
    }),
  );

/** Runs one classifier on a job and writes `<job>/<classifier>.json`. */
export const runClassifier = createServerFn({ method: "POST" })
  .validator(
    jobInput.extend({
      classifier: z.enum(Object.keys(classifiers) as [ClassifierId, ...ClassifierId[]]),
    }),
  )
  .handler(({ data: { path, job, classifier } }) =>
    outcome(async () => {
      const jobDescription = await readMarkdown(path, job, "job.md");
      const run: Record<ClassifierId, () => Promise<ClassifierResult>> = {
        "professionalism-aspects": () => rateJobDescriptionProfessionalism(jobDescription),
        professionalism: async () => ({
          score: await scoreJobDescriptionProfessionalism(jobDescription),
        }),
        "cv-relevance": async () => ({
          score: await scoreCandidateJobMatch({
            resume: await readMarkdown(path, "resume.md"),
            jobDescription,
          }),
        }),
      };
      await writeJson(await run[classifier](), path, job, `${classifier}.json`);
    }),
  );

function metCount(match: MatchResult, importance: "required" | "preferred"): MetCount {
  const matches = match.matches.filter(
    ({ criterionId }) => match.criterions[criterionId]?.importance === importance,
  );
  const met = matches.filter(({ assessment }) => assessment === "met").length;
  return { met, total: matches.length };
}

function existsIn(path: string) {
  return (...parts: string[]) => stat(join(path, ...parts)).then(Boolean, () => false);
}

/** Sorted job folder names, i.e. subfolders with a job.md. */
async function listJobs(path: string): Promise<string[]> {
  const exists = existsIn(path);
  const jobs: string[] = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.isDirectory() && (await exists(entry.name, "job.md"))) jobs.push(entry.name);
  }
  return jobs.sort();
}

async function readClassifiers(path: string, job: string): Promise<FolderJob["classifiers"]> {
  const exists = existsIn(path);
  const results: FolderJob["classifiers"] = {};
  for (const id of Object.keys(classifiers) as ClassifierId[]) {
    if (await exists(job, `${id}.json`)) results[id] = await readJson(path, job, `${id}.json`);
  }
  return results;
}

/** Server function results cross the network, so failures become values instead of throws. */
async function outcome<T>(body: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, data: await body() };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}

async function readJson<T>(...parts: string[]): Promise<T> {
  // SAFETY: folder files are only written by the CLI and this module, as the requested type.
  return JSON.parse(await readFile(join(...parts), "utf8")) as T;
}

async function readMarkdown(...parts: string[]) {
  return parseMarkdownWithMeta(await readFile(join(...parts), "utf8"));
}

/** Writes via a temporary file so readers never see a partial file. */
async function writeJson(value: unknown, ...parts: string[]): Promise<void> {
  const path = join(...parts);
  await writeFile(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
  await rename(`${path}.tmp`, path);
}
