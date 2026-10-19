import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { TestCase } from "promptfoo";

import { parseMarkdownWithMeta } from "@/lib/markdown";

const casesDir = join(import.meta.dirname, "cases");

/**
 * One test per `cases/<name>/job.md`. Front matter goes to `vars.jobMetadata` only; `vars.job` is
 * the Markdown body, the same text the extractor and the judge see.
 */
export default async function tests(): Promise<TestCase[]> {
  const names = (await readdir(casesDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return Promise.all(
    names.map(async (name) => {
      const { markdown, metadata } = parseMarkdownWithMeta(
        await readFile(join(casesDir, name, "job.md"), "utf8"),
      );
      return {
        description: name,
        vars: { job: markdown, jobMetadata: metadata },
        metadata: { source: String(metadata.source) },
      };
    }),
  );
}
