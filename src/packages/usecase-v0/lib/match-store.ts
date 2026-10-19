import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { stringify } from "yaml";

import { type MarkdownWithMeta, parseMarkdownWithMeta } from "@/lib/markdown";
import type { ClassifierId, ClassifierResult } from "@/packages/classify";
import type { MatchResult } from "@/packages/matching";
import {
  type CandidateMetadata,
  type CandidateResume,
  candidateMetadataSchema,
} from "@/packages/structured-candidate";
import { type JobMetadata, type StructuredJob, jobMetadataSchema } from "@/packages/structured-job";

type JobClassifierId = Exclude<ClassifierId, "cv-relevance">;

/** Stored source documents, prepared matching inputs, and results; missing reads return undefined. */
export interface MatchStore {
  /** Sorted candidate IDs with a source document. */
  listCandidates(): Promise<string[]>;
  /** Sorted job IDs with a source document. */
  listJobs(): Promise<string[]>;
  /** Source resume Markdown and candidate metadata. */
  getCandidateDocument(
    candidateId: string,
  ): Promise<MarkdownWithMeta<CandidateMetadata> | undefined>;
  /** Prepared resume lines and role timeline. */
  getStructuredCandidate(candidateId: string): Promise<CandidateResume | undefined>;
  /** Source job Markdown and job metadata. */
  getJobDocument(jobId: string): Promise<MarkdownWithMeta<JobMetadata> | undefined>;
  /** Extracted job criterions and their evidence. */
  getStructuredJob(jobId: string): Promise<StructuredJob | undefined>;
  /** Assessments for one candidate–job pair. */
  getMatch(candidateId: string, jobId: string): Promise<MatchResult | undefined>;
  /** Overwrites the source resume, keyed by its metadata ID. */
  saveCandidateDocument(document: MarkdownWithMeta<CandidateMetadata>): Promise<void>;
  /** Overwrites the prepared resume, keyed by its metadata ID. */
  saveStructuredCandidate(candidate: CandidateResume): Promise<void>;
  /** Overwrites the source job, keyed by its metadata ID. */
  saveJobDocument(document: MarkdownWithMeta<JobMetadata>): Promise<void>;
  /** Overwrites extracted criterions, keyed by job metadata ID. */
  saveStructuredJob(job: StructuredJob): Promise<void>;
  /** Overwrites assessments, keyed by the result's candidate and job IDs. */
  saveMatch(match: MatchResult): Promise<void>;
  /** A job classifier result shared by all candidates. */
  getJobClassifier<K extends JobClassifierId>(
    jobId: string,
    classifier: K,
  ): Promise<ClassifierResult<K> | undefined>;
  /** Overwrites a shared job classifier result. */
  saveJobClassifier(jobId: string, result: ClassifierResult<JobClassifierId>): Promise<void>;
  /** Resume relevance for one candidate–job pair. */
  getCvRelevance(
    candidateId: string,
    jobId: string,
  ): Promise<ClassifierResult<"cv-relevance"> | undefined>;
  /** Overwrites resume relevance for one candidate–job pair. */
  saveCvRelevance(
    candidateId: string,
    jobId: string,
    result: ClassifierResult<"cv-relevance">,
  ): Promise<void>;
}

/** Opens a filesystem match store; writes overwrite directly and do not track freshness. */
export function openMatchStore(root: string): MatchStore {
  const candidateFile = (id: string, file: string) =>
    join(root, "candidates", folderName(id), file);
  const jobFile = (id: string, file: string) => join(root, "jobs", folderName(id), file);
  const matchFile = (candidateId: string, jobId: string, file: string) =>
    join(root, "matches", folderName(candidateId), folderName(jobId), file);
  return {
    listCandidates: () => listIds(join(root, "candidates"), "resume.md"),
    listJobs: () => listIds(join(root, "jobs"), "job.md"),
    async getCandidateDocument(id) {
      const text = await readIfExists(candidateFile(id, "resume.md"));
      if (text === undefined) return undefined;
      const document = parseMarkdownWithMeta(text);
      return {
        markdown: document.markdown,
        metadata: candidateMetadataSchema.parse(document.metadata),
      };
    },
    getStructuredCandidate: (id) => readJson(candidateFile(id, "candidate.json")),
    async getJobDocument(id) {
      const text = await readIfExists(jobFile(id, "job.md"));
      if (text === undefined) return undefined;
      const document = parseMarkdownWithMeta(text);
      return {
        markdown: document.markdown,
        metadata: { ...document.metadata, ...jobMetadataSchema.parse(document.metadata) },
      };
    },
    getStructuredJob: (id) => readJson(jobFile(id, "job.json")),
    getMatch: (candidateId, jobId) => readJson(matchFile(candidateId, jobId, "match.json")),
    saveCandidateDocument: (document) =>
      writeDocument(
        candidateFile(candidateMetadataSchema.parse(document.metadata).id, "resume.md"),
        document,
      ),
    saveStructuredCandidate: (candidate) =>
      writeJson(candidateFile(candidate.metadata.id, "candidate.json"), candidate),
    saveJobDocument: (document) =>
      writeDocument(jobFile(jobMetadataSchema.parse(document.metadata).id, "job.md"), document),
    saveStructuredJob: (job) => writeJson(jobFile(job.metadata.id, "job.json"), job),
    saveMatch: (match) => writeJson(matchFile(match.candidateId, match.jobId, "match.json"), match),
    getJobClassifier: (id, classifier) => readJson(jobFile(id, `${classifier}.json`)),
    saveJobClassifier: (id, result) => writeJson(jobFile(id, `${result.classifier}.json`), result),
    getCvRelevance: (candidateId, jobId) =>
      readJson(matchFile(candidateId, jobId, "cv-relevance.json")),
    saveCvRelevance: (candidateId, jobId, result) =>
      writeJson(matchFile(candidateId, jobId, "cv-relevance.json"), result),
  };
}

function folderName(id: string): string {
  const name = encodeURIComponent(id);
  if (!name || name === "." || name === "..") throw new Error(`Invalid id: "${id}"`);
  return name;
}

async function readIfExists(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

async function readJson<T>(path: string): Promise<T | undefined> {
  const text = await readIfExists(path);
  // SAFETY: JSON records are written through this module with the corresponding domain type.
  return text === undefined ? undefined : (JSON.parse(text) as T);
}

async function writeText(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

function writeJson(path: string, value: unknown): Promise<void> {
  return writeText(path, `${JSON.stringify(value, null, 2)}\n`);
}

function writeDocument<M extends object>(
  path: string,
  document: MarkdownWithMeta<M>,
): Promise<void> {
  return writeText(path, `---\n${stringify(document.metadata)}---\n${document.markdown}`);
}

async function listIds(dir: string, file: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  const ids: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      await stat(join(dir, entry.name, file));
      ids.push(decodeURIComponent(entry.name));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return ids.sort();
}
