/**
 * Side-effect-free profile operation contracts; shared by services and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import {
  countryCodeSchema,
  employmentTypeSchema,
  locationTypeSchema,
} from "#packages/structured-job/schema";
import { structuredResumeSchema } from "#packages/structured-resume/schema";

/** Caller-supplied ID, e.g. "local:alex-example"; nonblank. */
const idSchema = z.string().regex(/\S/);

/** User-entered resume bucket title; surrounding whitespace is trimmed. */
const titleSchema = z.string().trim().min(1).max(200);

/** Resume facts the text usually omits; null or empty when not stated, like job posting facts. */
const resumeFactsShape = {
  /** Country of residence. */
  country: countryCodeSchema.nullable().default(null),
  /** Accepted employment types. */
  employmentTypes: z.array(employmentTypeSchema).default([]),
  /** Accepted work arrangements. */
  locationTypes: z.array(locationTypeSchema).default([]),
  /** CEFR level or native speaker per ISO 639-1 code, e.g. { uk: "native", en: "c1" }. */
  languages: z
    .record(z.string().regex(/^[a-z]{2}$/), z.enum(["a1", "a2", "b1", "b2", "c1", "c2", "native"]))
    .default({}),
};

/**
 * Input of Profile/createResumeBucket: a resume bucket and its original resume, made from
 * `source`, with the original resume's facts. The original resume may reuse the bucket ID.
 */
export const createResumeBucketInputSchema = z.object({
  userId: idSchema,
  bucketId: idSchema,
  resumeId: idSchema,
  title: titleSchema,
  ...resumeFactsShape,
  source: z.union([
    z.object({ pdfBase64: z.base64().min(1) }),
    z.object({ markdown: z.string().regex(/\S/) }),
  ]),
});

/** Input of Profile/createResumeBucket; omitted facts are not stated. */
export type CreateResumeBucketInput = z.input<typeof createResumeBucketInputSchema>;

/** Acknowledges creation without waiting for resume processing. */
export const createResumeBucketOutputSchema = z.object({ bucketId: idSchema, resumeId: idSchema });

/** Output of Profile/createResumeBucket. */
export type CreateResumeBucketOutput = z.infer<typeof createResumeBucketOutputSchema>;

/** One of the user's resume buckets; input of lookup and deletion. */
export const resumeBucketRefSchema = z.object({ userId: idSchema, bucketId: idSchema });

/** One of the user's resume buckets. */
export type ResumeBucketRef = z.infer<typeof resumeBucketRefSchema>;

/** Input of getResume, scoped to the owning user. */
export const getResumeInputSchema = z.object({ userId: idSchema, resumeId: idSchema });

/** Lookup of one original or derived resume owned by the user. */
export type GetResumeInput = z.infer<typeof getResumeInputSchema>;

/** Input of resume bucket listing. */
export const listResumeBucketsInputSchema = z.object({ userId: idSchema });

/** Input of resume bucket listing. */
export type ListResumeBucketsInput = z.infer<typeof listResumeBucketsInputSchema>;

/** Acknowledges deletion; also returned when the bucket was already deleted. */
export const deleteResumeBucketOutputSchema = z.object({ bucketId: idSchema });

/** Output of resume bucket deletion. */
export type DeleteResumeBucketOutput = z.infer<typeof deleteResumeBucketOutputSchema>;

/** One resume without its Markdown or structured resume. */
const resumeSummarySchema = z.object({
  id: idSchema,
  /** Resume it was derived from; null for the original resume. */
  parentId: idSchema.nullable(),
  /** Processing until its Markdown and structured resume are stored. */
  status: z.enum(["processing", "ready"]),
  ...resumeFactsShape,
});

/** One resume; Markdown and structured resume exist only when ready. */
export const resumeSchema = z.discriminatedUnion("status", [
  resumeSummarySchema.extend({ status: z.literal("processing") }),
  resumeSummarySchema.extend({
    status: z.literal("ready"),
    markdown: z.string(),
    structured: structuredResumeSchema,
  }),
]);

/** One resume, processing or ready. */
export type Resume = z.infer<typeof resumeSchema>;

/** One resume bucket with its original resume: the one the bucket was created with. */
const resumeBucketSchema = z.object({
  id: idSchema,
  title: titleSchema,
  original: resumeSchema,
});

/** The user's resume buckets that are not deleted, oldest first; resumes without content. */
export const listResumeBucketsOutputSchema = z.array(
  resumeBucketSchema.extend({
    original: resumeSummarySchema,
    /** ISO 8601 UTC creation time. */
    createdAt: z.iso.datetime(),
  }),
);

/** One listed resume bucket. */
export type ResumeBucketSummary = z.infer<typeof listResumeBucketsOutputSchema>[number];
