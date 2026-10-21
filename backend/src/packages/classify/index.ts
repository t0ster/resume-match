/**
 * Jev classifiers of job descriptions and candidate–job relevance; every result has a 0–1 score.
 * Metadata is not assessed; empty Markdown bodies are rejected.
 *
 * @packageDocumentation
 */

import { type CvRelevanceInput, scoreCvRelevance } from "./lib/cv-relevance";
import { type ProfessionalismInput, scoreProfessionalism } from "./lib/professionalism";
import {
  type ProfessionalismAspectsInput,
  rateProfessionalismAspects,
} from "./lib/professionalism-aspects";
import { type SeniorityFitInput, scoreSeniorityFit } from "./lib/seniority-fit";

export type { ProfessionalismAspectsInput } from "./lib/professionalism-aspects";
export type { ProfessionalismInput } from "./lib/professionalism";
export type { CvRelevanceInput } from "./lib/cv-relevance";
export type { SeniorityFitInput } from "./lib/seniority-fit";
export type {
  ClassifierId,
  ClassifierResult,
  CvRelevanceResult,
  ProfessionalismAspectsResult,
  ProfessionalismResult,
  SeniorityFitResult,
} from "./schema";

import type { ClassifierId, ClassifierResult, ClassifierResults } from "./schema";

/** Inputs by classifier ID; result shapes are owned by the schemas. */
interface ClassifierInputs {
  "professionalism-aspects": ProfessionalismAspectsInput;
  professionalism: ProfessionalismInput;
  "cv-relevance": CvRelevanceInput;
  "seniority-fit": SeniorityFitInput;
}

/** Input tagged with its classifier ID; a discriminated union when K is a union. */
export type ClassifierInput<K extends ClassifierId = ClassifierId> = {
  [P in K]: { classifier: P } & ClassifierInputs[P];
}[K];

/** Runs the classifier named by `input.classifier`. */
export async function classify<K extends ClassifierId>(
  input: ClassifierInput<K>,
): Promise<ClassifierResult<K>> {
  const classifier: K = input.classifier;
  const result = await classifiers[classifier](input);
  return { classifier, ...result };
}

/** Classifier function by id. */
const classifiers: {
  [K in ClassifierId]: (input: ClassifierInputs[K]) => Promise<NonNullable<ClassifierResults[K]>>;
} = {
  "professionalism-aspects": rateProfessionalismAspects,
  professionalism: scoreProfessionalism,
  "cv-relevance": scoreCvRelevance,
  "seniority-fit": scoreSeniorityFit,
};
