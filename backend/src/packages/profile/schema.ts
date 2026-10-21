/**
 * Side-effect-free profile operation contracts; shared by services and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { structuredVariantSchema } from "#packages/structured-variant/schema";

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
 * Resume facts the text usually omits, stored on the resume, not the variant. Enum values are
 * snake_case; ISO codes stay as published. Null or empty when not stated, like job posting facts.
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

/** Caller-supplied resume or variant ID, e.g. "local:alex-example"; nonblank. */
const idSchema = z.string().min(1).regex(/\S/);

/** Uploaded resume file: a PDF or Markdown. */
const resumeSourceSchema = z.union([
  z.object({ pdfBase64: z.base64().min(1) }),
  z.object({ markdown: z.string() }),
]);

/** User-entered resume title; surrounding whitespace is trimmed. */
const titleSchema = z.string().trim().min(1).max(200);

/**
 * Input of Profile/createResume: a resume and its original variant, made from `source`. The caller
 * supplies stable IDs for both; the original variant may reuse the resume ID.
 */
export const createResumeInputSchema = z.object({
  userId: z.string().min(1),
  resumeId: idSchema,
  variantId: idSchema,
  title: titleSchema,
  /** Omitted facts are not stated. */
  country: countrySchema.optional(),
  employmentTypes: employmentTypesSchema.optional(),
  locationTypes: locationTypesSchema.optional(),
  languages: languagesSchema.optional(),
  source: resumeSourceSchema,
});

/** Resume creation input, including user ownership, title and PDF or Markdown. */
export type CreateResumeInput = z.infer<typeof createResumeInputSchema>;

/** Acknowledges creation without waiting for variant processing. */
export const createResumeOutputSchema = z.object({
  resumeId: z.string().min(1),
  variantId: z.string().min(1),
});

/** Resume creation acknowledgement, not the completed resume. */
export type CreateResumeOutput = z.infer<typeof createResumeOutputSchema>;

/** Resume lookup input; both IDs must be nonempty. */
export const getResumeInputSchema = z.object({
  userId: z.string().min(1),
  resumeId: z.string().min(1),
});

/** Lookup input scoped to one user's resume. */
export type GetResumeInput = z.infer<typeof getResumeInputSchema>;

/** Resume listing input; the user ID must be nonempty. */
export const listResumesInputSchema = z.object({ userId: z.string().min(1) });

/** Listing input scoped to one user. */
export type ListResumesInput = z.infer<typeof listResumesInputSchema>;

/** Soft-deletion input; both IDs must be nonempty. */
export const deleteResumeInputSchema = z.object({
  userId: z.string().min(1),
  resumeId: z.string().min(1),
});

/** Soft-deletion input scoped to one user's resume. */
export type DeleteResumeInput = z.infer<typeof deleteResumeInputSchema>;

/** Acknowledges deletion; also returned when the resume was already deleted. */
export const deleteResumeOutputSchema = z.object({ resumeId: z.string().min(1) });

/** Resume deletion acknowledgement. */
export type DeleteResumeOutput = z.infer<typeof deleteResumeOutputSchema>;

const variantRefSchema = z.object({
  id: z.string().min(1),
  /** Variant it was derived from; null for the original variant. */
  parentId: z.string().min(1).nullable(),
});

/** Resume variant lifecycle contract; Markdown and structured variant exist only when ready. */
export const resumeVariantSchema = z.discriminatedUnion("status", [
  variantRefSchema.extend({ status: z.literal("processing") }),
  variantRefSchema.extend({
    status: z.literal("ready"),
    markdown: z.string(),
    structured: structuredVariantSchema,
  }),
]);

/** One resume variant, processing or ready, independent of its persistence representation. */
export type ResumeVariant = z.infer<typeof resumeVariantSchema>;

/** One resume with its original variant, independent of its persistence representation. */
export const resumeSchema = z.object({
  id: z.string().min(1),
  title: titleSchema,
  ...resumeFactsShape,
  /** The original variant: the one the resume was created with. */
  original: resumeVariantSchema,
});

/** One resume with its original variant, processing or ready. */
export type Resume = z.infer<typeof resumeSchema>;

/** One listed resume: its original variant's ID and status, no Markdown or structured variant. */
export const resumeSummarySchema = z.object({
  id: z.string().min(1),
  title: titleSchema,
  ...resumeFactsShape,
  original: variantRefSchema.extend({ status: z.enum(["processing", "ready"]) }),
  /** ISO 8601 creation time. */
  createdAt: z.iso.datetime({ offset: true }),
});

/** A listed resume, independent of its persistence representation. */
export type ResumeSummary = z.infer<typeof resumeSummarySchema>;

/** The user's resumes that are not deleted, oldest first. */
export const listResumesOutputSchema = z.array(resumeSummarySchema);
