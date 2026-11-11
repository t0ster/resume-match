/**
 * PDF to Markdown conversion by one model call. Expected model failures are {@link ModelError}s;
 * unexpected failures are defects.
 */
export * as ResumeExtraction from "./service";

import { generateText } from "ai";
import { Context, Effect, Layer } from "effect";

import { modelSettings, toModelError } from "#lib/llm/ai-sdk";
import { type ModelError } from "#lib/llm/errors";

export interface Interface {
  /**
   * Converts a PDF document to Markdown; blank when it has no readable text.
   * One model call without retries: callers own retrying.
   */
  readonly fromPdf: (pdf: Uint8Array) => Effect.Effect<string, ModelError>;
}

/** PDF to Markdown conversion. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/resume-extraction/ResumeExtraction",
) {}

const prompt = `Convert this PDF to Markdown.
Keep substantive document wording verbatim;
do not summarize, translate, or add content.
Preserve headings, lists, tables, links and identity/contact information.
Keep text that shares one visual row on one line.
Write every role header (job or position entry) as one heading line, \`### Company — Title | Dates\`, the same shape for every role.
Omit page numbers and repeated layout-only headers and footers, including a repeated candidate name alongside pagination.
Preserve the legitimate first-page name, headings and all unique content; do not remove substantive content just because it appears near a page edge.
Reply with the Markdown only, without code fences.
If the PDF has no readable text, reply with nothing.`;

/** Times out after five minutes, aborting the request. */
export const layer = Layer.succeed(
  Service,
  Service.of({
    fromPdf: Effect.fn("ResumeExtraction.fromPdf")((pdf) =>
      Effect.tryPromise({
        try: (signal) =>
          generateText({
            ...modelSettings(),
            abortSignal: signal,
            maxRetries: 0,
            messages: [
              {
                role: "user",
                content: [
                  { type: "file", data: pdf, mediaType: "application/pdf" },
                  {
                    type: "text",
                    text: prompt,
                  },
                ],
              },
            ],
          }).then(({ text }) => text),
        catch: (cause) => cause,
      }).pipe(
        Effect.timeout("300 seconds"),
        Effect.catch(toModelError("resume-extraction:fromPdf")),
      ),
    ),
  }),
);
