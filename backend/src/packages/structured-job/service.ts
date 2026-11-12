/**
 * Structured job extraction: a job's criterions and the Job Markdown quotes they rest on, by one
 * model call. Expected model failures are {@link ModelError}s and the errors in `./schema`;
 * unexpected failures are defects.
 */
export * as StructuredJob from "./service";

import { Context, type Effect, Layer } from "effect";

import type { ModelError } from "#lib/llm/errors";

import { extractStructuredJob } from "./lib/extract";
import type * as StructuredJobSchema from "./schema";

export interface Interface {
  /**
   * Extracts job criterions from Job Markdown; every evidence quote is an exact substring of it.
   * Blank Markdown has none. One model call without retries: callers own retrying.
   */
  readonly extract: (
    jobMarkdown: string,
  ) => Effect.Effect<
    StructuredJobSchema.StructuredJob,
    ModelError | StructuredJobSchema.StructuredJobEvidenceNotFound
  >;
}

/** Structured job extraction. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/structured-job/StructuredJob",
) {}

export const layer = Layer.succeed(Service, Service.of({ extract: extractStructuredJob }));
