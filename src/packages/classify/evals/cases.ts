import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { TestCase } from "promptfoo";

/** Match-jobs run used as eval input: one folder per job with job.md, plus resume.md (gitignored data/). */
const casesDir = resolve(import.meta.dirname, "../../../../data/matches/run-1792190696");

/** One test per job folder, each with the run's resume; professionalism ignores `resume`. */
export default async function tests(): Promise<TestCase[]> {
  const resume = await readFile(join(casesDir, "resume.md"), "utf8");
  const jobIds = (await readdir(casesDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return Promise.all(
    jobIds.map(async (jobId) => ({
      description: jobId,
      vars: { jobId, job: await readFile(join(casesDir, jobId, "job.md"), "utf8"), resume },
    })),
  );
}
