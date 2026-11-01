/**
 * Jev classifiers: job classifiers read Job Markdown; match classifiers read resume and Job
 * Markdown; metadata is not assessed. Every result has a 0–1 score. Expected model failures are
 * {@link ModelError}s; unexpected failures are defects.
 */
export * as Classify from "./service";

import { Context, Effect, Layer, Schema } from "effect";

import type { ModelError } from "#lib/llm";

import { scoreCvRelevance } from "./lib/cv-relevance";
import { scoreJobProfessionalism } from "./lib/job-professionalism";
import { rateJobProfessionalismExtended } from "./lib/job-professionalism-extended";
import { scoreSeniorityFit } from "./lib/seniority-fit";
import {
  type ClassifierId,
  type ClassifierInput,
  type ClassifierResult,
  classifierInputSchema,
} from "./schema";

export interface Interface {
  /**
   * Runs the classifier named by `input.classifier`, once; callers own retrying. Invalid input is
   * a defect.
   */
  readonly classify: <K extends ClassifierId>(
    input: ClassifierInput<K>,
  ) => Effect.Effect<ClassifierResult<K>, ModelError>;
}

/** Job and match classifiers. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/classify/Classify",
) {}

/** Classifier function by ID. */
const classifiers: {
  [K in ClassifierId]: (
    input: ClassifierInput<K>,
  ) => Effect.Effect<ClassifierResult<K>, ModelError>;
} = {
  "job-professionalism-extended": rateJobProfessionalismExtended,
  "job-professionalism": scoreJobProfessionalism,
  "cv-relevance": scoreCvRelevance,
  "seniority-fit": scoreSeniorityFit,
};

export const layer = Layer.succeed(
  Service,
  Service.of({
    classify: Effect.fn("Classify.classify")(function* <K extends ClassifierId>(
      input: ClassifierInput<K>,
    ): Effect.fn.Return<ClassifierResult<K>, ModelError> {
      // Checks only; the K-typed input is passed on.
      yield* Schema.decodeUnknownEffect(classifierInputSchema)(input).pipe(Effect.orDie);
      const classifier: K = input.classifier;
      return yield* classifiers[classifier](input);
    }),
  }),
);
