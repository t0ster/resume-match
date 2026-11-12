/**
 * Structured resume extraction: a resume's numbered lines and its roles as stated, by one model
 * call. Expected model failures are {@link ModelError}s; unexpected failures are defects.
 */
export * as StructuredResume from "./service";

import { Context, type Effect, Layer } from "effect";

import type { ModelError } from "#lib/llm/errors";

import { extractStructuredResume } from "./lib/extract";
import type * as StructuredResumeSchema from "./schema";

export interface Interface {
  /**
   * Prepares resume Markdown for matching: splits it into numbered lines and locates the stated
   * roles by line ID. Blank Markdown has no lines. One model call without retries: callers own
   * retrying.
   */
  readonly extract: (
    resumeMarkdown: string,
  ) => Effect.Effect<StructuredResumeSchema.StructuredResume, ModelError>;
}

/** Structured resume extraction. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/structured-resume/StructuredResume",
) {}

export const layer = Layer.succeed(Service, Service.of({ extract: extractStructuredResume }));
