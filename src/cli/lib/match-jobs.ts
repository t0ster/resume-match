import { copyFile, mkdir, readdir, rename, stat, utimes } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { parseMarkdownWithMeta } from "@/lib/markdown";
import { type CandidateResume, extractCandidateResume } from "@/packages/candidate-resume";
import { matchCandidateToJob } from "@/packages/matching";
import {
  extractJobCriterions,
  jobMetadataSchema,
  type StructuredJob,
} from "@/packages/structured-job";

/** Inputs of the folder matching pipeline run by `bun src/cli match`. */
export interface MatchJobsFolderInput {
  /** Folder of job Markdown files; each `<slug>.md` gets the output folder `<outDir>/<slug>/`. */
  jobsDir: string;
  resumePath: string;
  outDir: string;
  /** Month that current resume roles run to, "YYYY-MM". */
  asOf: string;
  /** Jobs processed at once; at least 1. */
  concurrency: number;
}

/**
 * Matches one resume against every job in a folder, writing `<outDir>/{resume.md,candidate.json}`
 * and `<outDir>/<slug>/{job.md,job.json,match.json}`. Like `make`, an output is rebuilt only when
 * missing or older than its inputs, so reruns resume after failures. Returns the failed job count.
 */
export async function matchJobsFolder(input: MatchJobsFolderInput): Promise<number> {
  const { jobsDir, resumePath, outDir, asOf } = input;
  const slugs = (await readdir(jobsDir))
    .filter((name) => name.endsWith(".md"))
    .map((name) => basename(name, ".md"))
    .sort();
  await mkdir(outDir, { recursive: true });
  // Copy inputs before any LLM call, so an interrupted run's output lists all its jobs.
  // The viewer reads them, e.g. resume.md for the CV relevance classifier.
  await copyIfStale(resumePath, join(outDir, "resume.md"));
  for (const slug of slugs) {
    await copyIfStale(join(jobsDir, `${slug}.md`), join(outDir, slug, "job.md"));
  }

  const candidatePath = join(outDir, "candidate.json");
  if (await isStale(candidatePath, [resumePath])) {
    console.error(`Preparing candidate resume; reference month ${asOf}`);
    const candidate = await extractCandidateResume({
      resume: parseMarkdownWithMeta(await Bun.file(resumePath).text()),
      asOf,
    });
    await writeJsonAtomically(candidatePath, candidate);
  }
  // SAFETY: candidate.json is only ever written above from extractCandidateResume output.
  const candidate = (await Bun.file(candidatePath).json()) as CandidateResume;

  let failures = 0;
  let next = 0;
  const worker = async () => {
    while (next < slugs.length) {
      const slug = slugs[next++]!;
      try {
        await matchJob(join(outDir, slug), candidatePath, candidate);
        console.error(`OK ${slug}`);
      } catch (error) {
        failures++;
        console.error(`FAIL ${slug}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: input.concurrency }, worker));
  console.error(`Done: ${slugs.length - failures} ok, ${failures} failed`);
  return failures;
}

async function copyIfStale(source: string, destination: string): Promise<void> {
  if (!(await isStale(destination, [source]))) return;
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination);
  // Keep the source mtime so the copy alone never makes outputs built from it look stale.
  const { atime, mtime } = await stat(source);
  await utimes(destination, atime, mtime);
}

async function matchJob(
  jobOutDir: string,
  candidatePath: string,
  candidate: CandidateResume,
): Promise<void> {
  const jobMdPath = join(jobOutDir, "job.md");
  const jobJsonPath = join(jobOutDir, "job.json");
  if (await isStale(jobJsonPath, [jobMdPath])) {
    const document = parseMarkdownWithMeta(await Bun.file(jobMdPath).text());
    const job = await extractJobCriterions({
      markdown: document.markdown,
      metadata: jobMetadataSchema.parse(document.metadata),
    });
    await writeJsonAtomically(jobJsonPath, job);
  }

  const matchJsonPath = join(jobOutDir, "match.json");
  if (await isStale(matchJsonPath, [jobJsonPath, candidatePath])) {
    // SAFETY: job.json is only ever written above from extractJobCriterions output.
    const job = (await Bun.file(jobJsonPath).json()) as StructuredJob;
    await writeJsonAtomically(matchJsonPath, await matchCandidateToJob(candidate, job));
  }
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

async function writeJsonAtomically(path: string, value: unknown): Promise<void> {
  const temporaryPath = `${path}.tmp`;
  await Bun.write(temporaryPath, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporaryPath, path);
}
