/**
 * Side-effect-free profile operation contracts; shared by services and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { structuredResumeSchema } from "#packages/structured-resume/schema";

/** Country of residence: ISO 3166-1 alpha-2, e.g. "UA". */
const countrySchema = z.string().regex(/^[A-Z]{2}$/);

/** Accepted employment types: schema.org JobPosting `employmentType`, snake_case; same values as jobs. */
const employmentTypesSchema = z.array(
  z.enum([
    "full_time",
    "part_time",
    "contractor",
    "temporary",
    "intern",
    "volunteer",
    "per_diem",
    "other",
  ]),
);

/** Accepted work arrangements; "telecommute" is remote; same values as jobs. */
const locationTypesSchema = z.array(z.enum(["telecommute", "onsite", "hybrid"]));

/** Level per ISO 639-1 code: CEFR level or native speaker, e.g. { uk: "native", en: "c1" }. */
const languagesSchema = z.record(
  z.string().length(2),
  z.enum(["a1", "a2", "b1", "b2", "c1", "c2", "native"]),
);

/**
 * Resume facts the text usually omits, stored on the resume. Enum values are snake_case; ISO codes
 * stay as published. Null or empty when not stated, like job posting facts.
 */
const resumeFactsShape = {
  /** Null when not stated. */
  country: countrySchema.nullable(),
  /** Empty when not stated. */
  employmentTypes: employmentTypesSchema,
  /** Empty when not stated. */
  locationTypes: locationTypesSchema,
  /** Empty when not stated. */
  languages: languagesSchema,
};

/** Caller-supplied resume bucket or resume ID, e.g. "local:alex-example"; nonblank. */
const idSchema = z.string().min(1).regex(/\S/);

/** Uploaded resume file: a PDF or Markdown. */
const resumeSourceSchema = z.union([
  z.object({ pdfBase64: z.base64().min(1) }),
  z.object({ markdown: z.string() }),
]);

/** User-entered resume bucket title; surrounding whitespace is trimmed. */
const titleSchema = z.string().trim().min(1).max(200);

/**
 * Input of Profile/createResumeBucket: a resume bucket and its original resume, made from
 * `source`. The caller supplies stable IDs for both; the original resume may reuse the bucket ID.
 */
export const createResumeBucketInputSchema = z.object({
  userId: z.string().min(1),
  bucketId: idSchema,
  resumeId: idSchema,
  title: titleSchema,
  /** Facts of the original resume; omitted facts are not stated. */
  country: countrySchema.optional(),
  employmentTypes: employmentTypesSchema.optional(),
  locationTypes: locationTypesSchema.optional(),
  languages: languagesSchema.optional(),
  source: resumeSourceSchema,
});

/** Resume bucket creation input: user ownership, title, original resume facts and PDF or Markdown. */
export type CreateResumeBucketInput = z.infer<typeof createResumeBucketInputSchema>;

/** Acknowledges creation without waiting for resume processing. */
export const createResumeBucketOutputSchema = z.object({
  bucketId: z.string().min(1),
  resumeId: z.string().min(1),
});

/** Resume bucket creation acknowledgement, not the completed resume. */
export type CreateResumeBucketOutput = z.infer<typeof createResumeBucketOutputSchema>;

/** Resume bucket lookup input; both IDs must be nonempty. */
export const getResumeBucketInputSchema = z.object({
  userId: z.string().min(1),
  bucketId: z.string().min(1),
});

/** Lookup input scoped to one user's resume bucket. */
export type GetResumeBucketInput = z.infer<typeof getResumeBucketInputSchema>;

/** Resume bucket listing input; the user ID must be nonempty. */
export const listResumeBucketsInputSchema = z.object({ userId: z.string().min(1) });

/** Listing input scoped to one user. */
export type ListResumeBucketsInput = z.infer<typeof listResumeBucketsInputSchema>;

/** Soft-deletion input; both IDs must be nonempty. */
export const deleteResumeBucketInputSchema = z.object({
  userId: z.string().min(1),
  bucketId: z.string().min(1),
});

/** Soft-deletion input scoped to one user's resume bucket. */
export type DeleteResumeBucketInput = z.infer<typeof deleteResumeBucketInputSchema>;

/** Acknowledges deletion; also returned when the bucket was already deleted. */
export const deleteResumeBucketOutputSchema = z.object({ bucketId: z.string().min(1) });

/** Resume bucket deletion acknowledgement. */
export type DeleteResumeBucketOutput = z.infer<typeof deleteResumeBucketOutputSchema>;

const resumeRefSchema = z.object({
  id: z.string().min(1),
  /** Resume it was derived from; null for the original resume. */
  parentId: z.string().min(1).nullable(),
  ...resumeFactsShape,
});

/** Resume lifecycle contract; Markdown and structured resume exist only when ready. */
export const resumeSchema = z.discriminatedUnion("status", [
  resumeRefSchema.extend({ status: z.literal("processing") }),
  resumeRefSchema.extend({
    status: z.literal("ready"),
    markdown: z.string(),
    structured: structuredResumeSchema,
  }),
]);

/** One resume, processing or ready, independent of its persistence representation. */
export type Resume = z.infer<typeof resumeSchema>;

/** One listed resume: its facts and status, no Markdown or structured resume. */
export const resumeSummarySchema = resumeRefSchema.extend({
  status: z.enum(["processing", "ready"]),
});

/** A listed resume, independent of its persistence representation. */
export type ResumeSummary = z.infer<typeof resumeSummarySchema>;

/** One resume bucket with its original resume, independent of its persistence representation. */
export const resumeBucketSchema = z.object({
  id: z.string().min(1),
  title: titleSchema,
  /** The original resume: the one the bucket was created with. */
  original: resumeSchema,
});

/** One resume bucket with its original resume, processing or ready. */
export type ResumeBucket = z.infer<typeof resumeBucketSchema>;

/** One listed resume bucket: its original resume's summary. */
export const resumeBucketSummarySchema = z.object({
  id: z.string().min(1),
  title: titleSchema,
  original: resumeSummarySchema,
  /** ISO 8601 creation time. */
  createdAt: z.iso.datetime({ offset: true }),
});

/** A listed resume bucket, independent of its persistence representation. */
export type ResumeBucketSummary = z.infer<typeof resumeBucketSummarySchema>;

/** The user's resume buckets that are not deleted, oldest first. */
export const listResumeBucketsOutputSchema = z.array(resumeBucketSummarySchema);
