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
import type { ClassifierResult } from "@/packages/classify";
import type { MatchResult } from "@/packages/matching";
import type { StructuredJob } from "@/packages/structured-job";

// Node APIs only: the viewer runs under Node. Files are written only through this module, so
// reads cast without validation.

/** Files of one candidate: `candidates/<candidateId>/`. */
interface CandidateArtifacts {
  resume: MarkdownWithMeta;
  candidate: CandidateResume;
}

/** Files of one job, shared by all candidates: `jobs/<jobId>/`. */
interface JobArtifacts {
  jobDescription: MarkdownWithMeta;
  structuredJob: StructuredJob;
  professionalism: ClassifierResult<"professionalism">;
  "professionalism-aspects": ClassifierResult<"professionalism-aspects">;
}

/** Files of one candidate–job pair: `matches/<candidateId>/<jobId>/`. */
interface MatchArtifacts {
  match: MatchResult;
  "cv-relevance": ClassifierResult<"cv-relevance">;
}

const fileNames: Record<
  keyof CandidateArtifacts | keyof JobArtifacts | keyof MatchArtifacts,
  string
> = {
  resume: "resume.md",
  candidate: "candidate.json",
  jobDescription: "job.md",
  structuredJob: "job.json",
  professionalism: "professionalism.json",
  "professionalism-aspects": "professionalism-aspects.json",
  match: "match.json",
  "cv-relevance": "cv-relevance.json",
};

/**
 * A match store: candidates and jobs keyed by their metadata ids, and one folder per
 * candidate–job pair. Ids are percent-encoded into folder names. Knows every file's path and
 * which files each derived file is built from; a derived file is stale when missing or older
 * than any of them, like `make`.
 */
export function openMatchStore(root: string) {
  const candidateDir = (id: string) => join(root, "candidates", folderName(id));
  const jobDir = (id: string) => join(root, "jobs", folderName(id));
  const matchDir = (candidateId: string, jobId: string) =>
    join(root, "matches", folderName(candidateId), folderName(jobId));

  return {
    /** Ids of candidates with a resume.md, sorted. */
    candidates: () => listIds(join(root, "candidates"), fileNames.resume),
    /** Ids of jobs with a job.md, sorted. */
    jobs: () => listIds(join(root, "jobs"), fileNames.jobDescription),

    candidate(id: string) {
      const files = artifactFiles<CandidateArtifacts>(candidateDir(id));
      return {
        ...files,
        /** Copies an outside resume in when it is newer, keeping its mtime. */
        copyIn: (source: string) => copyIfStale(source, files.path("resume")),
        /** candidate.json is built from resume.md. */
        isStale: (artifact: "candidate") => isStale(files.path(artifact), [files.path("resume")]),
      };
    },

    job(id: string) {
      const files = artifactFiles<JobArtifacts>(jobDir(id));
      return {
        ...files,
        /** Copies an outside job description in when it is newer, keeping its mtime. */
        copyIn: (source: string) => copyIfStale(source, files.path("jobDescription")),
        /** job.json is built from job.md. */
        isStale: (artifact: "structuredJob") =>
          isStale(files.path(artifact), [files.path("jobDescription")]),
      };
    },

    match(candidateId: string, jobId: string) {
      const files = artifactFiles<MatchArtifacts>(matchDir(candidateId, jobId));
      return {
        ...files,
        /** match.json is built from the job's job.json and the candidate's candidate.json. */
        isStale: (artifact: "match") =>
          isStale(files.path(artifact), [
            join(jobDir(jobId), fileNames.structuredJob),
            join(candidateDir(candidateId), fileNames.candidate),
          ]),
      };
    },
  };
}

export type MatchStore = ReturnType<typeof openMatchStore>;

/** Percent-encodes an id into one folder name; rejects ids that would name `.` or `..`. */
function folderName(id: string): string {
  const name = encodeURIComponent(id);
  if (!name || name === "." || name === "..") throw new Error(`Invalid id: "${id}"`);
  return name;
}

/** Typed reads and writes of the artifacts in one folder. */
function artifactFiles<A>(dir: string) {
  type Artifact = keyof A & keyof typeof fileNames;
  const path = (artifact: Artifact) => join(dir, fileNames[artifact]);
  return {
    path,
    has: (artifact: Artifact) => exists(path(artifact)),
    read: <K extends Artifact>(artifact: K) => readArtifact<A[K]>(path(artifact)),
    /** Reads the file, or returns undefined when it does not exist yet. */
    readIfExists: async <K extends Artifact>(artifact: K) =>
      (await exists(path(artifact))) ? readArtifact<A[K]>(path(artifact)) : undefined,
    /** Writes a JSON artifact; Markdown artifacts are only copied in. */
    write: async <K extends Exclude<Artifact, "resume" | "jobDescription">>(
      artifact: K,
      value: A[K],
    ) => {
      await mkdir(dir, { recursive: true });
      await writeJsonAtomically(path(artifact), value);
    },
  };
}

/** Decoded ids of the subfolders of `dir` that contain `file`, sorted. */
async function listIds(dir: string, file: string): Promise<string[]> {
  if (!(await exists(dir))) return [];
  const ids: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && (await exists(join(dir, entry.name, file)))) {
      ids.push(decodeURIComponent(entry.name));
    }
  }
  return ids.sort();
}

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
