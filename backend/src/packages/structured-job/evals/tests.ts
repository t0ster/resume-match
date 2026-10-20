import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { TestCase } from "promptfoo";

import { parseMarkdownWithMeta } from "#lib/markdown";

const casesDir = join(import.meta.dirname, "cases");

/**
 * One test per `cases/<name>/job.md`. `vars.job` is the Markdown body, the same text the
 * extractor and the judge see; front matter only labels the test's source.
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
        vars: { job: markdown },
        metadata: { source: String(metadata.source) },
      };
    }),
  );
}
