/**
 * Jev classifiers of job descriptions and candidate–job relevance; every result has a 0–1 score.
 *
 * @packageDocumentation
 */
import { typeSafeAi } from "@ai-sdk/typesafe-ai";
import { experimental_decide } from "ai";

import type { MarkdownWithMeta } from "@/lib/markdown";

import {
  type AspectRating,
  type JobDescriptionProfessionalism,
  type ProfessionalismAspect,
  professionalismQuestions,
} from "./lib/aspects";
import { type CandidateJobMatchInput, candidateJobMatchQuestion } from "./lib/match";
import { overallProfessionalismQuestion } from "./lib/overall";

/** Documents each classifier reads; metadata is not assessed. */
export interface ClassifierInputs {
  /** Seven Jev aspects of the description, averaged with equal weights. */
  "professionalism-aspects": { jobDescription: MarkdownWithMeta };
  /** One holistic Jev judgment of the description. */
  professionalism: { jobDescription: MarkdownWithMeta };
  /** Documented CV relevance, not actual ability or success probability. */
  "cv-relevance": CandidateJobMatchInput;
}

/** Result of each classifier. */
export interface ClassifierResults {
  "professionalism-aspects": JobDescriptionProfessionalism;
  professionalism: { score: number };
  "cv-relevance": { score: number };
}

export type ClassifierId = keyof ClassifierResults;

/** Input of {@link classify}: the classifier to run plus the documents it reads. */
export type ClassifierInput<K extends ClassifierId = ClassifierId> = {
  classifier: K;
} & ClassifierInputs[K];

const classifiers: {
  [K in ClassifierId]: (input: ClassifierInputs[K]) => Promise<ClassifierResults[K]>;
} = {
  "professionalism-aspects": ({ jobDescription }) =>
    rateJobDescriptionProfessionalism(jobDescription),
  professionalism: async ({ jobDescription }) => ({
    score: await scoreJobDescriptionProfessionalism(jobDescription),
  }),
  "cv-relevance": async (input) => ({ score: await scoreCandidateJobMatch(input) }),
};

// SAFETY: `classifiers` has exactly the ClassifierId keys.
export const classifierIds = Object.keys(classifiers) as ClassifierId[];

/** Runs one classifier; empty Markdown bodies are rejected. */
export function classify<K extends ClassifierId>(
  input: ClassifierInput<K>,
): Promise<ClassifierResults[K]> {
  return classifiers[input.classifier](input);
}

/**
 * Rates the description body on seven Jev aspects and returns their equal-weight average.
 * Metadata is not assessed.
 */
async function rateJobDescriptionProfessionalism(
  jobDescription: MarkdownWithMeta,
): Promise<JobDescriptionProfessionalism> {
  const body = jobDescription.markdown.trim();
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

/** Returns one holistic Jev score, normalized to 0–1; metadata is not assessed. */
async function scoreJobDescriptionProfessionalism(
  jobDescription: MarkdownWithMeta,
): Promise<number> {
  const body = jobDescription.markdown.trim();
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

/**
 * Scores documented candidate–job CV relevance on 0–1, not actual ability or success probability.
 * Metadata is not assessed; empty Markdown bodies are rejected.
 */
async function scoreCandidateJobMatch(input: CandidateJobMatchInput): Promise<number> {
  const resume = input.resume.markdown.trim();
  const jobDescription = input.jobDescription.markdown.trim();
  if (!resume) throw new Error("Candidate job match scoring requires a nonempty resume body");
  if (!jobDescription) {
    throw new Error("Candidate job match scoring requires a nonempty job description body");
  }
  const result = await experimental_decide({
    model: typeSafeAi.decisionModel("jev-latest"),
    state: { resume, jobDescription },
    questions: candidateJobMatchQuestion,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(60_000),
  });
  return result.answers.match.score / (candidateJobMatchQuestion.match.criteria.length - 1);
}
