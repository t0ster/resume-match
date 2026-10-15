import { generateText } from "ai";

import { modelSettings } from "@/lib/gateway";

/** Converts a PDF document to Markdown, preserving its wording, headings, lists and tables. */
export async function pdfToMarkdown(pdf: Uint8Array): Promise<string> {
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
  return text;
}
