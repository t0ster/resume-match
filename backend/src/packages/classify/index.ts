/**
 * Jev job classifiers of Job Markdown and match classifiers of a resume against a job; every
 * result has a 0–1 score.
 * Metadata is not assessed; empty Markdown bodies are defects. Expected failures are
 * {@link ModelError}s.
 *
 * @packageDocumentation
 */

import { Effect } from "effect";

import type { ModelError } from "#lib/llm";

import { type CvRelevanceInput, scoreCvRelevance } from "./lib/cv-relevance";
import { type JobProfessionalismInput, scoreJobProfessionalism } from "./lib/job-professionalism";
import {
  type JobProfessionalismExtendedInput,
  rateJobProfessionalismExtended,
} from "./lib/job-professionalism-extended";
import { type SeniorityFitInput, scoreSeniorityFit } from "./lib/seniority-fit";

export type { JobProfessionalismExtendedInput } from "./lib/job-professionalism-extended";
export type { JobProfessionalismInput } from "./lib/job-professionalism";
export type { CvRelevanceInput } from "./lib/cv-relevance";
export type { SeniorityFitInput } from "./lib/seniority-fit";
export type {
  ClassifierId,
  CvRelevanceResult,
  JobProfessionalismExtendedResult,
  JobProfessionalismResult,
  SeniorityFitResult,
} from "./schema";

import type { ClassifierId, JobClassifierResults, MatchClassifierResults } from "./schema";

type ClassifierResults = JobClassifierResults & MatchClassifierResults;

/** Result tagged with its classifier ID; a discriminated union when K is a union. */
export type ClassifierResult<K extends ClassifierId = ClassifierId> = {
  [P in K]: { classifier: P } & NonNullable<ClassifierResults[P]>;
}[K];

/** Inputs by classifier ID; result shapes are owned by the schemas. */
interface ClassifierInputs {
  "job-professionalism-extended": JobProfessionalismExtendedInput;
  "job-professionalism": JobProfessionalismInput;
  "cv-relevance": CvRelevanceInput;
  "seniority-fit": SeniorityFitInput;
}

/** Input tagged with its classifier ID; a discriminated union when K is a union. */
export type ClassifierInput<K extends ClassifierId = ClassifierId> = {
  [P in K]: { classifier: P } & ClassifierInputs[P];
}[K];

/** Runs the classifier named by `input.classifier`, once; callers own retrying. */
export const classify = Effect.fn("Classify.classify")(function* <K extends ClassifierId>(
  input: ClassifierInput<K>,
): Effect.fn.Return<ClassifierResult<K>, ModelError> {
  const classifier: K = input.classifier;
  const result = yield* classifiers[classifier](input);
  return { classifier, ...result };
});

/** Classifier function by id. */
const classifiers: {
  [K in ClassifierId]: (
    input: ClassifierInputs[K],
  ) => Effect.Effect<NonNullable<ClassifierResults[K]>, ModelError>;
} = {
  "job-professionalism-extended": rateJobProfessionalismExtended,
  "job-professionalism": scoreJobProfessionalism,
  "cv-relevance": scoreCvRelevance,
  "seniority-fit": scoreSeniorityFit,
};
