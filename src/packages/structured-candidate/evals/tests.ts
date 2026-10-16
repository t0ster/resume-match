import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import type { TestCase } from "promptfoo";

import { resumeMarkdownDir } from "@/lib/eval-data";

/** One test per resume Markdown file (scripts/resumes-to-markdown.ts). */
export default async function tests(): Promise<TestCase[]> {
  const dir = resumeMarkdownDir;
  const names = (await readdir(dir, { recursive: true }))
    .filter((name) => name.endsWith(".md"))
    .sort();
  return Promise.all(
    names.map(async (name) => {
      const documentId = basename(name, ".md");
      return {
        description: documentId,
        vars: { documentId, resume: await readFile(join(dir, name), "utf8") },
        metadata: { source: documentId.split("-")[0]! },
      };
    }),
  );
}
