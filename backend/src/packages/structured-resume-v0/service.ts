/**
 * Legacy candidate profile extraction; not used by the current matching flow, which uses
 * `structured-resume`'s numbered lines and computed timeline instead. Expected model failures are
 * {@link ModelError}s and the errors in `./schema`; unexpected failures are defects.
 */
export * as StructuredResumeV0 from "./service";

import { Context, type Effect, Layer } from "effect";

import type { ModelError } from "#lib/llm/errors";

import { extractCandidateProfile } from "./lib/extract";
import type * as StructuredResumeV0Schema from "./schema";

export interface Interface {
  /**
   * Extracts a candidate profile from one resume, preserving its metadata. The model sees only
   * the Markdown; every evidence quote is an exact substring of it. Blank Markdown has an empty
   * profile. One model call without retries: callers own retrying.
   */
  readonly extract: (
    input: StructuredResumeV0Schema.ExtractCandidateProfileInput,
  ) => Effect.Effect<
    StructuredResumeV0Schema.CandidateProfile,
    ModelError | StructuredResumeV0Schema.CandidateProfileEvidenceNotFound
  >;
}

/** Legacy candidate profile extraction. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/structured-resume-v0/StructuredResumeV0",
) {}

export const layer = Layer.succeed(Service, Service.of({ extract: extractCandidateProfile }));
