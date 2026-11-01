/**
 * PDF to Markdown conversion by one model call. Expected model failures are {@link ModelError}s;
 * unexpected failures are defects.
 */
export * as PdfToMarkdown from "./service";

import { Context, type Effect, type Layer } from "effect";

import type { ModelError } from "#lib/llm";

export interface Interface {
  /**
   * Converts a PDF document to Markdown, keeping its wording verbatim and its headings, lists,
   * tables and links. One model call without retries: callers own retrying.
   */
  readonly convert: (pdf: Uint8Array) => Effect.Effect<string, ModelError>;
}

/** PDF to Markdown conversion. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/pdf-to-markdown/PdfToMarkdown",
) {}

// TODO(#20): implement.
export declare const layer: Layer.Layer<Service>;
