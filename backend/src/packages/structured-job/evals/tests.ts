import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { Exit, Schema } from "effect";
import type { TestCase } from "promptfoo";

import { parseMarkdownWithMeta } from "#lib/markdown";

import { answerKeySchema } from "./alignment";

const jobsDir = join(import.meta.dirname, "jobs");

/**
 * One test per `jobs/<name>.md`. `vars.job` is the Markdown body, the text the extractor and the
 * judges see; the header's `key` (answer key) goes to `vars.key` for the alignment assertion.
 */
export default async function tests(): Promise<TestCase[]> {
  const files = (await readdir(jobsDir)).filter((file) => file.endsWith(".md")).sort();
  return Promise.all(
    files.map(async (file) => {
      const { markdown, metadata } = parseMarkdownWithMeta(
        await readFile(join(jobsDir, file), "utf8"),
      );
      const decoded = Schema.decodeUnknownExit(answerKeySchema)(metadata.key);
      if (Exit.isFailure(decoded)) {
        throw new Error(`${file}: header key is missing or malformed: ${decoded.cause}`);
      }
      const key = decoded.value;
      return {
        description: basename(file, ".md"),
        vars: { job: markdown, key },
        metadata: { source: String(metadata.source) },
      };
    }),
  );
}
