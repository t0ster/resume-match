import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import type { TestCase } from "promptfoo";

import { parseMarkdownWithMeta } from "#lib/markdown";

const jobsDir = join(import.meta.dirname, "jobs");

/**
 * One test per `jobs/<name>.md`: `vars.job` is the Markdown body, `vars.candidateCountries` the
 * job's candidate countries (JSON), and the header's `key` (expected ranges) goes to `vars.key` (JSON) for the
 * answer-key assertion, never to the extractor.
 */
export default async function tests(): Promise<TestCase[]> {
  const files = (await readdir(jobsDir)).filter((file) => file.endsWith(".md")).sort();
  return Promise.all(
    files.map(async (file) => {
      const { markdown, metadata } = parseMarkdownWithMeta(
        await readFile(join(jobsDir, file), "utf8"),
      );
      if (!Array.isArray(metadata.key) || !Array.isArray(metadata.candidateCountries)) {
        throw new Error(`${file}: header key or candidateCountries is missing`);
      }
      return {
        description: basename(file, ".md"),
        // promptfoo expands array vars into one test per element: pass them as JSON.
        vars: {
          job: markdown,
          candidateCountries: JSON.stringify(metadata.candidateCountries),
          key: JSON.stringify(metadata.key),
        },
        metadata: { source: String(metadata.source) },
      };
    }),
  );
}
