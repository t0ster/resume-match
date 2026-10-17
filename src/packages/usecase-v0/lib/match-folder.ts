import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import { type MarkdownWithMeta, parseMarkdownWithMeta } from "@/lib/markdown";
import type { CandidateResume } from "@/packages/candidate-resume";
import type { ClassifierId, ClassifierResult } from "@/packages/classify";
import type { MatchResult } from "@/packages/matching";
import type { StructuredJob } from "@/packages/structured-job";

// Node APIs only: the viewer runs under Node. Files are written only through this module, so
// reads cast without validation.

/** Folder-level files: `<folder>/resume.md` and `<folder>/candidate.json`. */
interface FolderArtifacts {
  resume: MarkdownWithMeta;
  candidate: CandidateResume;
}

/** Per-job files: `<folder>/<job>/{job.md,job.json,match.json,<classifier>.json}`. */
type JobArtifacts = {
  jobDescription: MarkdownWithMeta;
  structuredJob: StructuredJob;
  match: MatchResult;
} & { [K in ClassifierId]: ClassifierResult<K> };

type FolderArtifact = keyof FolderArtifacts;
type JobArtifact = keyof JobArtifacts;

const folderFiles: Record<FolderArtifact, string> = {
  resume: "resume.md",
  candidate: "candidate.json",
};

function jobFile(artifact: JobArtifact): string {
  switch (artifact) {
    case "jobDescription":
      return "job.md";
    case "structuredJob":
      return "job.json";
    case "match":
      return "match.json";
    default:
      return `${artifact}.json`;
  }
}

/**
 * A match folder: one resume matched against a folder of jobs. Knows every file's path and which
 * files each derived file is built from; a derived file is stale when missing or older than
 * any of them, like `make`.
 */
export function openMatchFolder(folder: string) {
  const folderPath = (artifact: FolderArtifact) => join(folder, folderFiles[artifact]);
  const jobPath = (job: string, artifact: JobArtifact) => join(folder, job, jobFile(artifact));

  return {
    /** Sorted job folder names, i.e. subfolders with a job.md. */
    async jobs(): Promise<string[]> {
      const jobs: string[] = [];
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        if (entry.isDirectory() && (await exists(jobPath(entry.name, "jobDescription")))) {
          jobs.push(entry.name);
        }
      }
      return jobs.sort();
    },
    read: <K extends FolderArtifact>(artifact: K) =>
      readArtifact<FolderArtifacts[K]>(folderPath(artifact)),
    write: (artifact: "candidate", value: CandidateResume) =>
      writeJsonAtomically(folderPath(artifact), value),
    /** Copies an outside file in when it is newer, keeping its mtime so dependents stay fresh. */
    copyIn: (artifact: "resume", source: string) => copyIfStale(source, folderPath(artifact)),
    /** candidate.json is built from resume.md. */
    isStale: (artifact: "candidate") => isStale(folderPath(artifact), [folderPath("resume")]),

    /** One job folder; rejects names that would escape the match folder. */
    job(job: string) {
      if (!/^[^/\\]+$/.test(job) || job === "." || job === "..") {
        throw new Error(`Invalid job folder name: ${job}`);
      }
      const path = (artifact: JobArtifact) => jobPath(job, artifact);
      const inputs: Record<"structuredJob" | "match", string[]> = {
        structuredJob: [path("jobDescription")],
        match: [path("structuredJob"), folderPath("candidate")],
      };
      return {
        has: (artifact: JobArtifact) => exists(path(artifact)),
        read: <K extends JobArtifact>(artifact: K) => readArtifact<JobArtifacts[K]>(path(artifact)),
        /** Reads the file, or returns undefined when it does not exist yet. */
        readIfExists: async <K extends JobArtifact>(artifact: K) =>
          (await exists(path(artifact)))
            ? readArtifact<JobArtifacts[K]>(path(artifact))
            : undefined,
        write: <K extends Exclude<JobArtifact, "jobDescription">>(
          artifact: K,
          value: JobArtifacts[K],
        ) => writeJsonAtomically(path(artifact), value),
        copyIn: (artifact: "jobDescription", source: string) => copyIfStale(source, path(artifact)),
        isStale: (artifact: "structuredJob" | "match") => isStale(path(artifact), inputs[artifact]),
      };
    },
  };
}

export type MatchFolder = ReturnType<typeof openMatchFolder>;
export type JobFolder = ReturnType<MatchFolder["job"]>;

function exists(path: string): Promise<boolean> {
  return stat(path).then(Boolean, () => false);
}

/** True when `output` is missing or older than any input. */
async function isStale(output: string, inputs: string[]): Promise<boolean> {
  const outputStat = await stat(output).catch(() => undefined);
  if (!outputStat) return true;
  for (const input of inputs) {
    if ((await stat(input)).mtimeMs > outputStat.mtimeMs) return true;
  }
  return false;
}

async function copyIfStale(source: string, destination: string): Promise<void> {
  if (!(await isStale(destination, [source]))) return;
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination);
  const { atime, mtime } = await stat(source);
  await utimes(destination, atime, mtime);
}

async function readArtifact<T>(path: string): Promise<T> {
  const text = await readFile(path, "utf8");
  // SAFETY: Markdown artifacts are MarkdownWithMeta; JSON artifacts are written by this module
  // as the artifact's type.
  return (path.endsWith(".md") ? parseMarkdownWithMeta(text) : JSON.parse(text)) as T;
}

/** Writes via a temporary file so readers never see a partial file. */
async function writeJsonAtomically(path: string, value: unknown): Promise<void> {
  const temporaryPath = `${path}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporaryPath, path);
}
