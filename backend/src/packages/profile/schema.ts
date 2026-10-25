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

/** User-entered resume title; surrounding whitespace is trimmed. */
const titleSchema = z.string().trim().min(1).max(200);

/**
 * Candidate facts and preferences a resume text usually omits; null or empty when not stated,
 * like job posting facts.
 */
export const profileSchema = z.object({
  /** Country of residence. */
  country: countryCodeSchema.nullable(),
  /** Accepted employment types. */
  employmentTypes: z.array(employmentTypeSchema),
  /** Accepted work arrangements. */
  locationTypes: z.array(locationTypeSchema),
  /** CEFR level or native speaker per ISO 639-1 code, e.g. { uk: "native", en: "c1" }. */
  languages: z.record(
    z.string().regex(/^[a-z]{2}$/),
    z.enum(["a1", "a2", "b1", "b2", "c1", "c2", "native"]),
  ),
});

/** A job seeker's candidate facts and preferences. */
export type Profile = z.infer<typeof profileSchema>;

/** Input of getProfile. */
export const getProfileInputSchema = z.object({ userId: idSchema });

/** Input of getProfile. */
export type GetProfileInput = z.infer<typeof getProfileInputSchema>;

/** Input of updateProfile: every field, replacing the stored profile. */
export const updateProfileInputSchema = profileSchema.extend({ userId: idSchema });

/** Input of updateProfile. */
export type UpdateProfileInput = z.infer<typeof updateProfileInputSchema>;

/** Resume facts the text usually omits; null or empty when not stated, like job posting facts. */
const resumeFactsShape = {
  country: profileSchema.shape.country.default(null),
  employmentTypes: profileSchema.shape.employmentTypes.default([]),
  locationTypes: profileSchema.shape.locationTypes.default([]),
  languages: profileSchema.shape.languages.default({}),
};

/**
 * Input of Profile/createResume: a titled resume made from `source`, with its facts.
 */
export const createResumeInputSchema = z.object({
  userId: idSchema,
  resumeId: idSchema,
  title: titleSchema,
  ...resumeFactsShape,
  source: z.union([
    z.object({ pdfBase64: z.base64().min(1) }),
    z.object({ markdown: z.string().regex(/\S/) }),
  ]),
});

/** Input of Profile/createResume; omitted facts are not stated. */
export type CreateResumeInput = z.input<typeof createResumeInputSchema>;

/** Acknowledges creation without waiting for resume processing. */
export const createResumeOutputSchema = z.object({ resumeId: idSchema });

/** Output of Profile/createResume. */
export type CreateResumeOutput = z.infer<typeof createResumeOutputSchema>;

/** One of the user's resumes; input of lookup and deletion. */
export const resumeRefSchema = z.object({ userId: idSchema, resumeId: idSchema });

/** One of the user's resumes. */
export type ResumeRef = z.infer<typeof resumeRefSchema>;

/** Input of getResume, scoped to the owning user. */
export const getResumeInputSchema = z.object({ userId: idSchema, resumeId: idSchema });

/** Lookup of one resume owned by the user. */
export type GetResumeInput = z.infer<typeof getResumeInputSchema>;

/** Input of resume listing. */
export const listResumesInputSchema = z.object({ userId: idSchema });

/** Input of resume listing. */
export type ListResumesInput = z.infer<typeof listResumesInputSchema>;

/** Acknowledges deletion; also returned when the resume was already deleted. */
export const deleteResumeOutputSchema = z.object({ resumeId: idSchema });

/** Output of resume deletion. */
export type DeleteResumeOutput = z.infer<typeof deleteResumeOutputSchema>;

/** One resume without its Markdown or structured resume. */
const resumeSummarySchema = z.object({
  id: idSchema,
  title: titleSchema,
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

/** The user's visible resumes, oldest first, without content. */
export const listResumesOutputSchema = z.array(
  resumeSummarySchema.extend({
    /** ISO 8601 UTC creation time. */
    createdAt: z.iso.datetime(),
  }),
);

/** One listed resume, without Markdown or structured content. */
export type ResumeSummary = z.infer<typeof listResumesOutputSchema>[number];
