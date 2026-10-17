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
/**
 * Jev classifiers of job descriptions and candidate–job relevance; every result has a 0–1 score.
 * Metadata is not assessed; empty Markdown bodies are rejected.
 *
 * @packageDocumentation
 */
import {
  type ProfessionalismAspectsInput,
  type ProfessionalismAspectsResult,
  rateProfessionalismAspects,
} from "./lib/professionalism-aspects";

export type {
  ProfessionalismAspectsInput,
  ProfessionalismAspectsResult,
} from "./lib/professionalism-aspects";
export type { CvRelevanceInput, CvRelevanceResult } from "./lib/cv-relevance";
export type { ProfessionalismInput, ProfessionalismResult } from "./lib/professionalism";

export type ClassifierInput = ProfessionalismAspectsInput | ProfessionalismInput | CvRelevanceInput;
export type ClassifierResult =
  | ProfessionalismAspectsResult
  | ProfessionalismResult
  | CvRelevanceResult;
export type ClassifierId = ClassifierInput["classifier"];

export const classifierIds: ClassifierId[] = [
  "professionalism-aspects",
  "professionalism",
  "cv-relevance",
];

/** Runs the classifier named by `input.classifier`. */
export function classify(input: ClassifierInput): Promise<ClassifierResult> {
  switch (input.classifier) {
    case "professionalism-aspects":
      return rateProfessionalismAspects(input);
    case "professionalism":
      return scoreProfessionalism(input);
    case "cv-relevance":
      return scoreCvRelevance(input);
  }
}
