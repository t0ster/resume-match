/**
 * Side-effect-free schemas for classifier inputs and stored classifier results.
 * @packageDocumentation
 */
import { Schema, Struct } from "effect";

const classifierScoreSchema = Schema.Struct({
  score: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
});

const jobProfessionalismExtendedResultSchema = Schema.Struct({
  ...classifierScoreSchema.fields,
  aspects: Schema.Struct({
    roleSpecificity: classifierScoreSchema,
    requirementAssessability: classifierScoreSchema,
    requirementPriority: classifierScoreSchema,
    requirementRelevance: classifierScoreSchema,
    organizationalContext: classifierScoreSchema,
    realisticExpectationDisclosure: classifierScoreSchema,
    internalConsistency: classifierScoreSchema,
  }),
});

/**
 * Job classifier results by ID; the classifiers read only the Job Markdown, and the results are
 * stored with the job.
 */
export const jobClassifierResultsSchema = Schema.Struct({
  "job-professionalism": Schema.optionalKey(classifierScoreSchema),
  "job-professionalism-extended": Schema.optionalKey(jobProfessionalismExtendedResultSchema),
});

/** Job classifier results; absent keys mean no result, not a zero score. */
export type JobClassifierResults = typeof jobClassifierResultsSchema.Type;

/**
 * Match classifier results by ID; the classifiers read both Markdowns, and the results are stored
 * with the match.
 */
export const matchClassifierResultsSchema = Schema.Struct({
  "cv-relevance": Schema.optionalKey(classifierScoreSchema),
  "seniority-fit": Schema.optionalKey(classifierScoreSchema),
});

/** Match classifier results; absent keys mean no result, not a zero score. */
export type MatchClassifierResults = typeof matchClassifierResultsSchema.Type;

/** A classifier that reads only the Job Markdown. */
export const jobClassifierIdSchema = Schema.Literals(
  Struct.keys(jobClassifierResultsSchema.fields),
);

/** Names a classifier that reads only the Job Markdown. */
export type JobClassifierId = typeof jobClassifierIdSchema.Type;

/** A classifier that reads the resume and Job Markdown. */
export const matchClassifierIdSchema = Schema.Literals(
  Struct.keys(matchClassifierResultsSchema.fields),
);

/** Names a classifier that reads the resume and the Job Markdown. */
export type MatchClassifierId = typeof matchClassifierIdSchema.Type;

/** Any job or match classifier. */
export type ClassifierId = JobClassifierId | MatchClassifierId;

/** One classifier's result, without its ID. */
export type ClassifierResult<K extends ClassifierId> = NonNullable<
  (JobClassifierResults & MatchClassifierResults)[K]
>;

/** One holistic professionalism judgment, 0–1. */
export type JobProfessionalismResult = NonNullable<JobClassifierResults["job-professionalism"]>;

/** Seven aspect scores and their equal-weight mean, all 0–1. */
export type JobProfessionalismExtendedResult = NonNullable<
  JobClassifierResults["job-professionalism-extended"]
>;

/** One dimension of Job Markdown professionalism. */
export type JobProfessionalismAspect = keyof JobProfessionalismExtendedResult["aspects"];

/** Rubric position scaled from 0 (worst) to 1 (best). */
export type AspectRating = JobProfessionalismExtendedResult["aspects"][JobProfessionalismAspect];

/** Documented resume relevance, 0–1; not actual ability or success probability. */
export type CvRelevanceResult = NonNullable<MatchClassifierResults["cv-relevance"]>;

/** Documented seniority fit, 0–1; low when far off in either direction. */
export type SeniorityFitResult = NonNullable<MatchClassifierResults["seniority-fit"]>;

/** Markdown, checked nonempty after trimming but passed on as given. */
const markdownSchema = Schema.String.check(
  Schema.makeFilter((markdown) => markdown.trim().length > 0 || "Expected nonempty Markdown"),
);

/** Fields a job classifier reads. */
const jobFields = { jobMarkdown: markdownSchema };

/** Fields a match classifier reads; resume metadata is not assessed. */
const matchFields = { ...jobFields, resumeMarkdown: markdownSchema };

/** One classifier run, tagged by `classifier`; its Markdown is nonempty after trimming. */
export const classifierInputSchema = Schema.Union([
  Schema.Struct({ classifier: Schema.tag("job-professionalism"), ...jobFields }),
  Schema.Struct({ classifier: Schema.tag("job-professionalism-extended"), ...jobFields }),
  Schema.Struct({ classifier: Schema.tag("cv-relevance"), ...matchFields }),
  Schema.Struct({ classifier: Schema.tag("seniority-fit"), ...matchFields }),
]).pipe(Schema.toTaggedUnion("classifier"));

type ClassifierFields = { [P in JobClassifierId]: Schema.Struct<typeof jobFields>["Type"] } & {
  [P in MatchClassifierId]: Schema.Struct<typeof matchFields>["Type"];
};

/**
 * One run of classifier K; a discriminated union when K is a union. Built per kind, not from the
 * schema cases, so generic callers keep K.
 */
export type ClassifierInput<K extends ClassifierId = ClassifierId> = {
  [P in K]: { readonly classifier: P } & ClassifierFields[P];
}[K];

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// Compile-time check: the schema has exactly one case per classifier, typed as its
// `ClassifierInput`. The schema validates without transforming, so `classify` passes the original
// input on.
({
  "job-professionalism": true,
  "job-professionalism-extended": true,
  "cv-relevance": true,
  "seniority-fit": true,
  cases: true,
}) satisfies {
  [P in ClassifierId]: Same<(typeof classifierInputSchema.cases)[P]["Type"], ClassifierInput<P>>;
} & { cases: Same<keyof typeof classifierInputSchema.cases, ClassifierId> };
