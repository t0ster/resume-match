/**
 * Side-effect-free schemas for stored classifier results.
 * @packageDocumentation
 */
import { z } from "zod";

const classifierScoreSchema = z.object({ score: z.number().min(0).max(1) });

const jobProfessionalismExtendedResultSchema = classifierScoreSchema.extend({
  aspects: z.object({
    roleSpecificity: classifierScoreSchema,
    requirementAssessability: classifierScoreSchema,
    requirementPriority: classifierScoreSchema,
    requirementRelevance: classifierScoreSchema,
    organizationalContext: classifierScoreSchema,
    realisticExpectationDisclosure: classifierScoreSchema,
    internalConsistency: classifierScoreSchema,
  }),
});

/** Stored results by classifier ID; absent keys mean no result, not a zero score. */
export const classifierResultsSchema = z.object({
  "job-professionalism": classifierScoreSchema.optional(),
  "job-professionalism-extended": jobProfessionalismExtendedResultSchema.optional(),
  "cv-relevance": classifierScoreSchema.optional(),
  "seniority-fit": classifierScoreSchema.optional(),
});

/** Job-only classifier results: they read only the Job Markdown and are stored on the job. */
export const jobClassifierResultsSchema = classifierResultsSchema.pick({
  "job-professionalism": true,
  "job-professionalism-extended": true,
});

/** Resume–job classifier results: they read both Markdowns and are stored with a match. */
export const resumeJobClassifierResultsSchema = classifierResultsSchema.pick({
  "cv-relevance": true,
  "seniority-fit": true,
});

/** Job-only and resume–job classifier results. */
export type ClassifierResults = z.infer<typeof classifierResultsSchema>;

/** One holistic professionalism judgment, 0–1. */
export type JobProfessionalismResult = NonNullable<ClassifierResults["job-professionalism"]>;

/** Documented resume relevance, 0–1; not actual ability or success probability. */
export type CvRelevanceResult = NonNullable<ClassifierResults["cv-relevance"]>;

/** Documented seniority fit, 0–1; low when far off in either direction. */
export type SeniorityFitResult = NonNullable<ClassifierResults["seniority-fit"]>;

/** Seven aspect scores and their equal-weight mean, all 0–1. */
export type JobProfessionalismExtendedResult = NonNullable<
  ClassifierResults["job-professionalism-extended"]
>;

/** One dimension of Job Markdown professionalism. */
export type JobProfessionalismAspect = keyof JobProfessionalismExtendedResult["aspects"];

/** Rubric position scaled from 0 (worst) to 1 (best). */
export type AspectRating = JobProfessionalismExtendedResult["aspects"][JobProfessionalismAspect];

/** Identifier of a classifier defined by the result schemas. */
export type ClassifierId = keyof ClassifierResults;

/** Result tagged with its classifier ID; a discriminated union when K is a union. */
export type ClassifierResult<K extends ClassifierId = ClassifierId> = {
  [P in K]: { classifier: P } & NonNullable<ClassifierResults[P]>;
}[K];
