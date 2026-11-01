/**
 * Matching core: assesses a structured job's criterions against a structured resume, citing resume
 * lines as evidence. Expected model failures are {@link ModelError}s; unexpected failures are
 * defects.
 */
export * as MatchingCore from "./service";

import { Context, type Effect, type Layer } from "effect";

import type { ModelError } from "#lib/llm";

import type * as MatchingCoreSchema from "./schema";

export interface Interface {
  /**
   * Assesses job criterions against numbered resume lines and their timeline as of `asOf`;
   * metadata is not assessed. One criterion assessment per criterion, in job order; none for a
   * job without criterions. One model call without retries: callers own retrying.
   */
  readonly assessCriterions: (
    input: MatchingCoreSchema.AssessCriterionsInput,
  ) => Effect.Effect<ReadonlyArray<MatchingCoreSchema.CriterionAssessment>, ModelError>;
}

/** Criterion-by-criterion matching of resumes to jobs. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/matching-core/MatchingCore",
) {}

// TODO(#20): implement.
export declare const layer: Layer.Layer<Service>;
