/**
 * Jev classifiers of job descriptions and candidate–job relevance; every result has a 0–1 score.
 * Metadata is not assessed; empty Markdown bodies are rejected.
 *
 * @packageDocumentation
 */

import {
  type CvRelevanceInput,
  type CvRelevanceResult,
  scoreCvRelevance,
} from "./lib/cv-relevance";
import {
  type ProfessionalismInput,
  type ProfessionalismResult,
  scoreProfessionalism,
} from "./lib/professionalism";
import {
  type ProfessionalismAspectsInput,
  type ProfessionalismAspectsResult,
  rateProfessionalismAspects,
} from "./lib/professionalism-aspects";

export type {
  ProfessionalismAspectsInput,
  ProfessionalismAspectsResult,
} from "./lib/professionalism-aspects";
export type { ProfessionalismInput, ProfessionalismResult } from "./lib/professionalism";
export type { CvRelevanceInput, CvRelevanceResult } from "./lib/cv-relevance";

/** Input and result of each classifier, by classifier id. */
interface Classifiers {
  "professionalism-aspects": {
    input: ProfessionalismAspectsInput;
    result: ProfessionalismAspectsResult;
  };
  professionalism: { input: ProfessionalismInput; result: ProfessionalismResult };
  "cv-relevance": { input: CvRelevanceInput; result: CvRelevanceResult };
}

export type ClassifierId = keyof Classifiers;

/** Input of classifier `K`, tagged with its id; a discriminated union when `K` is a union. */
export type ClassifierInput<K extends ClassifierId = ClassifierId> = {
  [P in K]: { classifier: P } & Classifiers[P]["input"];
}[K];

/** Result of classifier `K`, tagged with its id; a discriminated union when `K` is a union. */
export type ClassifierResult<K extends ClassifierId = ClassifierId> = {
  [P in K]: { classifier: P } & Classifiers[P]["result"];
}[K];

export const classifierIds: ClassifierId[] = [
  "professionalism-aspects",
  "professionalism",
  "cv-relevance",
];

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
  [K in ClassifierId]: (input: Classifiers[K]["input"]) => Promise<Classifiers[K]["result"]>;
} = {
  "professionalism-aspects": rateProfessionalismAspects,
  professionalism: scoreProfessionalism,
  "cv-relevance": scoreCvRelevance,
};
