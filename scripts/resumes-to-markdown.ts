/**
 * Converts the sampled resume PDFs to Markdown once, so evals read the same text every run.
 * Existing Markdown files are kept; delete them to redo.
 *
 *   bun scripts/resumes-to-markdown.ts
 */
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

import { resumeMarkdownDir, resumePdfDir } from "@/lib/eval-data";
import { type CandidateFacts, pdfToMarkdown } from "@/packages/pdf-to-markdown";

const CONCURRENCY = 4;

/** Placeholder: the sampled resumes come without candidate facts. */
const PLACEHOLDER_CANDIDATE_FACTS: CandidateFacts = {
  country: "UA",
  employmentTypes: ["FULL_TIME"],
  locationTypes: ["TELECOMMUTE"],
  languages: { en: "B2" },
};

const inDir = resumePdfDir;
const outDir = resumeMarkdownDir;
await mkdir(outDir, { recursive: true });

const queue = (await readdir(inDir)).filter((name) => name.endsWith(".pdf"));
let failed = 0;

async function worker() {
  for (let name = queue.shift(); name; name = queue.shift()) {
    const out = Bun.file(join(outDir, name.replace(/\.pdf$/, ".md")));
    if (await out.exists()) continue;
    try {
      await Bun.write(
        out,
        await pdfToMarkdown(await Bun.file(join(inDir, name)).bytes(), PLACEHOLDER_CANDIDATE_FACTS),
      );
      console.log(`ok   ${name}`);
    } catch (error) {
      failed++;
      console.error(`fail ${name}: ${error instanceof Error ? error.message : error}`);
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, worker));
if (failed) process.exitCode = 1;
