import { generateText } from "ai";
import { z } from "zod";

import { modelSettings } from "@/lib/llm";
import type { MarkdownWithMeta } from "@/lib/markdown";

/** Candidate metadata a CV usually omits; answers recurring match follow-up questions. */
export const pdfCandidateMetadataSchema = z.object({
  /** Stable nonblank candidate ID, e.g. "local:alex-example"; required to import the resume. */
  id: z.string().min(1).regex(/\S/),
  /** ISO 3166-1 alpha-2, e.g. "UA". */
  country: z.string().length(2),
  /** Employment types the candidate accepts; schema.org JobPosting `employmentType` vocabulary, same as job frontmatter. */
  employmentTypes: z.array(
    z.enum([
      "FULL_TIME",
      "PART_TIME",
      "CONTRACTOR",
      "TEMPORARY",
      "INTERN",
      "VOLUNTEER",
      "PER_DIEM",
      "OTHER",
    ]),
  ),
  /** Work arrangements the candidate accepts; "TELECOMMUTE" (remote) matches job frontmatter `locationType`. */
  locationTypes: z.array(z.enum(["TELECOMMUTE", "ONSITE", "HYBRID"])),
  /** ISO 639-1 code → CEFR level or native speaker, e.g. { uk: "NATIVE", en: "C1" }. */
  languages: z.record(z.string().length(2), z.enum(["A1", "A2", "B1", "B2", "C1", "C2", "NATIVE"])),
});

/** Candidate metadata inferred from `pdfCandidateMetadataSchema`. */
export type PdfCandidateMetadata = z.infer<typeof pdfCandidateMetadataSchema>;

/**
 * Converts a PDF document to Markdown, preserving its wording, headings, lists and tables.
 * Returns candidate metadata separately as metadata.
 */
export async function pdfToMarkdown(
  pdf: Uint8Array,
  candidateMetadata: PdfCandidateMetadata,
): Promise<MarkdownWithMeta<PdfCandidateMetadata>> {
  const { text } = await generateText({
    abortSignal: AbortSignal.timeout(300_000),
    maxRetries: 0,
    ...modelSettings(),
    messages: [
      {
        role: "user",
        content: [
          { type: "file", data: pdf, mediaType: "application/pdf" },
          {
            type: "text",
            text: "Convert this PDF to Markdown. Keep the original wording verbatim; do not summarize, translate, or add content. Preserve headings, lists, tables and links. Reply with the Markdown only, without code fences.",
          },
        ],
      },
    ],
  });
  return { markdown: text, metadata: candidateMetadata };
}
