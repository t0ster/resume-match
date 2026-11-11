/**
 * Matching core: assesses a structured job's criterions against a structured resume, citing resume
 * lines as evidence. Expected model failures are {@link ModelError}s; unexpected failures are
 * defects.
 */
export * as MatchingCore from "./service";

import { Context, type Effect, Layer } from "effect";

import type { ModelError } from "#lib/llm/errors";

import { assessCriterions } from "./lib/assess-criterions";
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

export const layer = Layer.succeed(Service, Service.of({ assessCriterions }));
