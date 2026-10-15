import { generateText } from "ai";

import { modelSettings } from "@/lib/llm";

/** schema.org JobPosting `employmentType` values, same vocabulary as job frontmatter. */
type EmploymentType =
  | "FULL_TIME"
  | "PART_TIME"
  | "CONTRACTOR"
  | "TEMPORARY"
  | "INTERN"
  | "VOLUNTEER"
  | "PER_DIEM"
  | "OTHER";

/** Work arrangement; "TELECOMMUTE" (remote) matches job frontmatter `locationType`. */
type LocationType = "TELECOMMUTE" | "ONSITE" | "HYBRID";

/** CEFR proficiency level, or native speaker. */
type LanguageLevel = "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | "NATIVE";

/** Candidate facts a CV usually omits; answers recurring match follow-up questions. */
export interface CandidateFrontmatter {
  /** ISO 3166-1 alpha-2, e.g. "UA". */
  country: string;
  /** Employment types the candidate accepts. */
  employmentTypes: EmploymentType[];
  /** Work arrangements the candidate accepts. */
  locationTypes: LocationType[];
  /** ISO 639-1 code → level, e.g. { uk: "NATIVE", en: "C1" }. */
  languages: Record<string, LanguageLevel>;
}

/**
 * Converts a PDF document to Markdown, preserving its wording, headings, lists and tables.
 * Prepends `frontmatter` as YAML when given.
 */
export async function pdfToMarkdown(
  pdf: Uint8Array,
  frontmatter?: CandidateFrontmatter,
): Promise<string> {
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
  return frontmatter ? `---\n${Bun.YAML.stringify(frontmatter, null, 2)}\n---\n\n${text}` : text;
}
