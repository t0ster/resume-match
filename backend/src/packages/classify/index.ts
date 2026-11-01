/**
 * Jev job classifiers of Job Markdown and match classifiers of a resume against a job; every
 * result has a 0–1 score.
 * Metadata is not assessed; invalid input, such as empty Markdown, is a defect. Expected failures are
 * {@link ModelError}s.
 *
 * @packageDocumentation
 */

import { Effect, Schema } from "effect";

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

export type {
  ClassifierId,
  ClassifierInput,
  ClassifierResult,
  CvRelevanceResult,
  JobProfessionalismExtendedResult,
  JobProfessionalismResult,
  SeniorityFitResult,
} from "./schema";

/**
 * Runs the classifier named by `input.classifier`, once; callers own retrying. Invalid input is a
 * defect.
 */
export const classify = Effect.fn("Classify.classify")(function* <K extends ClassifierId>(
  input: ClassifierInput<K>,
): Effect.fn.Return<ClassifierResult<K>, ModelError> {
  // Checks only; the K-typed input is passed on.
  yield* Schema.decodeUnknownEffect(classifierInputSchema)(input).pipe(Effect.orDie);
  const classifier: K = input.classifier;
  return yield* classifiers[classifier](input);
});

/** Classifier function by id. */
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
