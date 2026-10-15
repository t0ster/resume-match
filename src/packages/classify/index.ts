import { typeSafeAi } from "@ai-sdk/typesafe-ai";
import { experimental_decide } from "ai";

import { splitYamlHeader } from "@/lib/utils";

import {
  type AspectRating,
  type JobDescriptionProfessionalism,
  type ProfessionalismAspect,
  professionalismQuestions,
} from "./lib/aspects";
import { overallProfessionalismQuestion } from "./lib/overall";

export type {
  AspectRating,
  JobDescriptionProfessionalism,
  ProfessionalismAspect,
} from "./lib/aspects";

/**
 * Rates the description body on seven Jev aspects and returns their equal-weight average.
 * A leading YAML header is excluded.
 */
export async function rateJobDescriptionProfessionalism(
  jobDescription: string,
): Promise<JobDescriptionProfessionalism> {
  const body = splitYamlHeader(jobDescription).body.trim();
  if (!body) throw new Error("Job professionalism rating requires a nonempty description body");
  const result = await experimental_decide({
    model: typeSafeAi.decisionModel("jev-latest"),
    state: { jobDescription: body },
    questions: professionalismQuestions,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(60_000),
  });
  const rating = (aspect: ProfessionalismAspect): AspectRating => ({
    score: result.answers[aspect].score / (professionalismQuestions[aspect].criteria.length - 1),
  });
  const aspects = {
    roleSpecificity: rating("roleSpecificity"),
    requirementAssessability: rating("requirementAssessability"),
    requirementPriority: rating("requirementPriority"),
    requirementRelevance: rating("requirementRelevance"),
    organizationalContext: rating("organizationalContext"),
    realisticExpectationDisclosure: rating("realisticExpectationDisclosure"),
    internalConsistency: rating("internalConsistency"),
  };
  const ratings = Object.values(aspects);
  return {
    score: ratings.reduce((total, aspect) => total + aspect.score, 0) / ratings.length,
    aspects,
  };
}

/** Returns one holistic Jev score, normalized to 0–1; a leading YAML header is excluded. */
export async function scoreJobDescriptionProfessionalism(jobDescription: string): Promise<number> {
  const body = splitYamlHeader(jobDescription).body.trim();
  if (!body) throw new Error("Job professionalism rating requires a nonempty description body");
  const result = await experimental_decide({
    model: typeSafeAi.decisionModel("jev-latest"),
    state: { jobDescription: body },
    questions: overallProfessionalismQuestion,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(60_000),
  });
  return (
    result.answers.professionalism.score /
    (overallProfessionalismQuestion.professionalism.criteria.length - 1)
  );
}
