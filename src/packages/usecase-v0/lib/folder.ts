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

// Match folder layout: <folder>/{resume.md,candidate.json} and one <folder>/<job>/ per job with
// job.md, job.json, match.json and <classifier>.json. Node APIs only: the viewer runs under Node.

/** Paths of one match folder. */
export function matchFolderPaths(folder: string) {
  return {
    resume: join(folder, "resume.md"),
    candidate: join(folder, "candidate.json"),
  };
}

/** Paths of one job folder; rejects job names that would escape the match folder. */
export function jobFolderPaths(folder: string, job: string) {
  if (!/^[^/\\]+$/.test(job) || job === "." || job === "..") {
    throw new Error(`Invalid job folder name: ${job}`);
  }
  const dir = join(folder, job);
  return {
    jobMarkdown: join(dir, "job.md"),
    structuredJob: join(dir, "job.json"),
    match: join(dir, "match.json"),
    classifier: (id: string) => join(dir, `${id}.json`),
  };
}

/** Sorted job folder names, i.e. subfolders with a job.md. */
export async function listJobFolders(folder: string): Promise<string[]> {
  const jobs: string[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory() && (await exists(join(folder, entry.name, "job.md")))) {
      jobs.push(entry.name);
    }
  }
  return jobs.sort();
}

export function exists(path: string): Promise<boolean> {
  return stat(path).then(Boolean, () => false);
}

/** True when `output` is missing or older than any input. */
export async function isStale(output: string, inputs: string[]): Promise<boolean> {
  const outputStat = await stat(output).catch(() => undefined);
  if (!outputStat) return true;
  for (const input of inputs) {
    if ((await stat(input)).mtimeMs > outputStat.mtimeMs) return true;
  }
  return false;
}

/** Copies when `destination` is stale, keeping the source mtime so dependents stay fresh. */
export async function copyIfStale(source: string, destination: string): Promise<void> {
  if (!(await isStale(destination, [source]))) return;
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination);
  const { atime, mtime } = await stat(source);
  await utimes(destination, atime, mtime);
}

export async function readJson<T>(path: string): Promise<T> {
  // SAFETY: match folder files are written only by this package, as the requested type.
  return JSON.parse(await readFile(path, "utf8")) as T;
}

export async function readMarkdown(path: string): Promise<MarkdownWithMeta> {
  return parseMarkdownWithMeta(await readFile(path, "utf8"));
}

/** Writes via a temporary file so readers never see a partial file. */
export async function writeJsonAtomically(path: string, value: unknown): Promise<void> {
  const temporaryPath = `${path}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporaryPath, path);
}
