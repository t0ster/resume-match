import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { stringify } from "yaml";
import { z } from "zod";

import { type MarkdownWithMeta, parseMarkdownWithMeta } from "#lib/markdown";
import type { ClassifierId } from "#packages/classify";
import { sourceDocumentToJob } from "#packages/crawler/source-document-to-job";
import { candidateMetadataSchema } from "#packages/structured-candidate";
import { structuredJobSchema } from "#packages/structured-job";

import type { ClassifierResultKey, MatchStore } from "./index";

const jobTagSchema = z.string().trim().min(1, "Job tag must not be blank");
const jobTagsSchema = z.array(jobTagSchema).transform((tags) => [...new Set(tags)].sort());

/**
 * Opens a filesystem match store; writes overwrite directly and do not track freshness.
 * Job tags live in each job's tags.json; overlapping tag mutations can lose updates.
 */
export function openFileMatchStore(root: string): MatchStore {
  const candidateFile = (id: string, file: string) =>
    join(root, "candidates", folderName(id), file);
  const jobFile = (id: string, file: string) => join(root, "jobs", folderName(id), file);
  const matchFile = (candidateId: string, jobId: string, file: string) =>
    join(root, "matches", folderName(candidateId), folderName(jobId), file);
  const classifierFile = (key: ClassifierResultKey, classifier: ClassifierId) =>
    "candidateId" in key
      ? matchFile(key.candidateId, key.jobId, `${classifier}.json`)
      : jobFile(key.jobId, `${classifier}.json`);

  const getJobTags = async (jobId: string): Promise<string[] | undefined> => {
    if ((await readIfExists(jobFile(jobId, "job.md"))) === undefined) return undefined;
    const text = await readIfExists(jobFile(jobId, "tags.json"));
    return text === undefined ? [] : jobTagsSchema.parse(JSON.parse(text));
  };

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
    async getJob(id) {
      const text = await readIfExists(jobFile(id, "job.md"));
      if (text === undefined) return undefined;
      const structured = await readIfExists(jobFile(id, "job.json"));
      return {
        ...sourceDocumentToJob(parseMarkdownWithMeta(text)),
        // Older job.json files also hold job metadata; parsing strips it.
        structured:
          structured === undefined ? null : structuredJobSchema.parse(JSON.parse(structured)),
      };
    },
    getJobTags,
    async addJobTag(jobId, tag) {
      const parsedTag = jobTagSchema.parse(tag);
      const tags = await getJobTags(jobId);
      if (tags === undefined) throw new Error(`Cannot tag unknown job: ${jobId}`);
      if (tags.includes(parsedTag)) return;
      await writeJson(jobFile(jobId, "tags.json"), [...tags, parsedTag].sort());
    },
    async removeJobTag(jobId, tag) {
      const parsedTag = jobTagSchema.parse(tag);
      const tags = await getJobTags(jobId);
      if (tags === undefined) throw new Error(`Cannot untag unknown job: ${jobId}`);
      if (!tags.includes(parsedTag)) return;
      await writeJson(
        jobFile(jobId, "tags.json"),
        tags.filter((existing) => existing !== parsedTag),
      );
    },
    getMatch: (candidateId, jobId) => readJson(matchFile(candidateId, jobId, "match.json")),
    saveCandidateDocument: (document) =>
      writeDocument(
        candidateFile(candidateMetadataSchema.parse(document.metadata).id, "resume.md"),
        document,
      ),
    saveStructuredCandidate: (candidate) =>
      writeJson(candidateFile(candidate.metadata.id, "candidate.json"), candidate),
    saveJobDocument: (document) =>
      writeDocument(jobFile(sourceDocumentToJob(document).id, "job.md"), document),
    saveStructuredJob: (jobId, structured) => writeJson(jobFile(jobId, "job.json"), structured),
    saveMatch: (match) => writeJson(matchFile(match.candidateId, match.jobId, "match.json"), match),
    getClassifierResult: (key, classifier) => readJson(classifierFile(key, classifier)),
    saveClassifierResult: (key, result) =>
      writeJson(classifierFile(key, result.classifier), result),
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
