/**
 * Converts the sampled resume PDFs to Markdown once, so evals read the same text every run.
 * Existing Markdown files are kept; delete them to redo.
 *
 *   bun scripts/resumes-to-markdown.ts
 */
import { mkdir, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import { resumeMarkdownDir, resumePdfDir } from "@/lib/eval-data";
import { serializeMarkdownWithMeta } from "@/lib/markdown";
import { type PdfCandidateMetadata, pdfToMarkdown } from "@/packages/pdf-to-markdown";

const CONCURRENCY = 4;

/** Placeholder: the sampled resumes come without candidate metadata; the id is per file. */
const PLACEHOLDER_CANDIDATE_METADATA: Omit<PdfCandidateMetadata, "id"> = {
  country: "UA",
  employmentTypes: ["FULL_TIME"],
  locationTypes: ["TELECOMMUTE"],
  languages: { en: "B2" },
};

const inDir = resumePdfDir;
const outDir = resumeMarkdownDir;
await mkdir(outDir, { recursive: true });

const queue = (await readdir(inDir, { recursive: true }))
  .filter((name) => name.endsWith(".pdf"))
  .sort();
let failed = 0;

async function worker() {
  for (let name = queue.shift(); name; name = queue.shift()) {
    const outPath = join(outDir, name.replace(/\.pdf$/, ".md"));
    const out = Bun.file(outPath);
    if (await out.exists()) continue;
    try {
      await mkdir(dirname(outPath), { recursive: true });
      await Bun.write(
        out,
        serializeMarkdownWithMeta(
          await pdfToMarkdown(await Bun.file(join(inDir, name)).bytes(), {
            id: `corpus:${name.replace(/\.pdf$/, "")}`,
            ...PLACEHOLDER_CANDIDATE_METADATA,
          }),
        ),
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
