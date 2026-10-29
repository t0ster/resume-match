/**
 * Side-effect-free profile operation contracts and domain errors; shared by services and HTTP
 * clients. Error statuses apply when an error crosses the HTTP API.
 * @packageDocumentation
 */
import { Schema } from "effect";

import {
  countryCodeSchema,
  employmentTypeSchema,
  locationTypeSchema,
} from "#packages/structured-job/schema";
import { structuredResumeSchema } from "#packages/structured-resume/schema";

/** User-entered resume title; surrounding whitespace is trimmed. */
const titleSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200));

/**
 * Candidate facts and preferences a resume text usually omits; null or empty when not stated,
 * like job posting facts.
 */
export const profileSchema = Schema.Struct({
  /** Country of residence. */
  country: Schema.NullOr(countryCodeSchema),
  /** Accepted employment types. */
  employmentTypes: Schema.Array(employmentTypeSchema),
  /** Accepted work arrangements. */
  locationTypes: Schema.Array(locationTypeSchema),
  /** CEFR level or native speaker per ISO 639-1 code, e.g. { uk: "native", en: "c1" }. */
  languages: Schema.Record(
    Schema.String,
    Schema.Literals(["a1", "a2", "b1", "b2", "c1", "c2", "native"]),
  ).check(Schema.isPropertyNames(Schema.String.check(Schema.isPattern(/^[a-z]{2}$/)))),
});

/** A job seeker's candidate facts and preferences. */
export type Profile = typeof profileSchema.Type;

/** Input of getProfile. */
export const getProfileInputSchema = Schema.Struct({ userId: Schema.NonEmptyString });

/** Input of getProfile. */
export type GetProfileInput = typeof getProfileInputSchema.Type;

/** Input of updateProfile: every field, replacing the stored profile. */
export const updateProfileInputSchema = Schema.Struct({
  ...profileSchema.fields,
  userId: Schema.NonEmptyString,
});

/** Input of updateProfile. */
export type UpdateProfileInput = typeof updateProfileInputSchema.Type;

/** Input of createResume: a titled resume whose original version is made from `source`. */
export const createResumeInputSchema = Schema.Struct({
  /** Reused by every retry of one creation request; repeats receive the first result. */
  requestId: Schema.NonEmptyString,
  userId: Schema.NonEmptyString,
  resumeId: Schema.NonEmptyString,
  title: titleSchema,
  source: Schema.Union([
    Schema.Struct({ pdfBase64: Schema.String.check(Schema.isBase64(), Schema.isMinLength(1)) }),
    Schema.Struct({ markdown: Schema.String.check(Schema.isPattern(/\S/)) }),
  ]),
});

/** Input of createResume. */
export type CreateResumeInput = typeof createResumeInputSchema.Type;

/** Acknowledges creation without waiting for resume processing. */
export const createResumeOutputSchema = Schema.Struct({ resumeId: Schema.NonEmptyString });

/** Output of createResume. */
export type CreateResumeOutput = typeof createResumeOutputSchema.Type;

/** One of the user's resumes; input of lookup and deletion. */
export const resumeRefSchema = Schema.Struct({
  userId: Schema.NonEmptyString,
  resumeId: Schema.NonEmptyString,
});

/** One of the user's resumes. */
export type ResumeRef = typeof resumeRefSchema.Type;

/** Input of getResume, scoped to the owning user. */
export const getResumeInputSchema = resumeRefSchema;

/** Lookup of one resume owned by the user. */
export type GetResumeInput = typeof getResumeInputSchema.Type;

/** Input of resume listing. */
export const listResumesInputSchema = getProfileInputSchema;

/** Input of resume listing. */
export type ListResumesInput = typeof listResumesInputSchema.Type;

/** Acknowledges deletion; also returned when the resume was already deleted. */
export const deleteResumeOutputSchema = createResumeOutputSchema;

/** Output of resume deletion. */
export type DeleteResumeOutput = typeof deleteResumeOutputSchema.Type;

/** One resume without its Markdown or structured resume. */
const resumeSummarySchema = Schema.Struct({
  id: Schema.NonEmptyString,
  title: titleSchema,
  /** ISO 8601 UTC creation time. */
  createdAt: Schema.String,
  /** Its version's processing status: processing until its Markdown and structured resume are stored. */
  status: Schema.Literals(["processing", "ready"]),
});

/** One resume; Markdown and structured resume exist only when ready. */
export const resumeSchema = Schema.Union([
  Schema.Struct({ ...resumeSummarySchema.fields, status: Schema.Literal("processing") }),
  Schema.Struct({
    ...resumeSummarySchema.fields,
    status: Schema.Literal("ready"),
    markdown: Schema.String,
    structured: structuredResumeSchema,
  }),
]);

/** One resume, processing or ready. */
export type Resume = typeof resumeSchema.Type;

/** The user's visible resumes, oldest first, without content. */
export const listResumesOutputSchema = Schema.Array(resumeSummarySchema);

/** One listed resume, without Markdown or structured content. */
export type ResumeSummary = typeof resumeSummarySchema.Type;

/** The user has no profile yet; one is created with their first profile update or resume. */
export class ProfileNotFound extends Schema.TaggedError<ProfileNotFound>()(
  "ProfileNotFound",
  { userId: Schema.String },
  { httpApiStatus: 404 },
) {}

/** The resume is absent, deleted or not the user's; these cases are indistinguishable. */
export class ResumeNotFound extends Schema.TaggedError<ResumeNotFound>()(
  "ResumeNotFound",
  { resumeId: Schema.String },
  { httpApiStatus: 404 },
) {}

/** The resume is still processing, so it cannot be matched yet. */
export class ResumeNotReady extends Schema.TaggedError<ResumeNotReady>()(
  "ResumeNotReady",
  { resumeId: Schema.String },
  { httpApiStatus: 412 },
) {}

/** Another creation request already took the resume ID; does not reveal its owner. */
export class ResumeAlreadyExists extends Schema.TaggedError<ResumeAlreadyExists>()(
  "ResumeAlreadyExists",
  { resumeId: Schema.String },
  { httpApiStatus: 409 },
) {}
