/**
 * Side-effect-free resume export contracts and domain errors; shared by services and HTTP clients.
 * Error statuses apply when an error crosses the HTTP API.
 * @packageDocumentation
 */
import { Schema, SchemaTransformation } from "effect";

import { resumeVersionRefSchema } from "#packages/profile/schema";

/** A struct whose decoding rejects keys it does not declare, whatever the caller's parse options. */
const exactStruct = <F extends Schema.Struct.Fields>(fields: F) => {
  const struct = Schema.Struct(fields);
  return Schema.Record(Schema.String, Schema.Unknown)
    .check(
      Schema.makeFilter(
        (input) => {
          const unknownKeys = Object.keys(input).filter((key) => !Object.hasOwn(fields, key));
          return unknownKeys.length === 0 || `unknown keys: ${unknownKeys.join(", ")}`;
        },
        { expected: `only the keys ${Object.keys(fields).join(", ")}` },
      ),
    )
    .pipe(Schema.decodeTo(struct, SchemaTransformation.passthrough({ strict: false })));
};

/**
 * The resume templates a version can be exported in: A (Technologies and Languages after the summary), B
 * (Technologies and Languages at the very bottom) or C (no Technologies and Languages).
 */
export const resumeTemplateIdSchema = Schema.Literals(["a", "b", "c"]);

/** One of the resume templates. */
export type ResumeTemplateId = typeof resumeTemplateIdSchema.Type;

/** One of the user's resume versions and the resume template to export it in. */
export const resumeExportInputSchema = Schema.Struct({
  ...resumeVersionRefSchema.fields,
  template: resumeTemplateIdSchema,
});

/** One of the user's resume versions in one of the resume templates. */
export type ResumeExportInput = typeof resumeExportInputSchema.Type;

/** Resume Markdown (not blank) and the resume template to render it in; no resume version involved. */
export const markdownExportInputSchema = Schema.Struct({
  markdown: Schema.String.check(Schema.isPattern(/\S/)),
  template: resumeTemplateIdSchema,
});

/** Resume Markdown in one of the resume templates. */
export type MarkdownExportInput = typeof markdownExportInputSchema.Type;

/** One role in the resume templates' data. */
const templateJobSchema = exactStruct({
  company: Schema.String,
  title: Schema.String,
  period: Schema.String,
  /** The role's intro line under its heading, before the bullets; shown in italics. */
  roleSummary: Schema.optionalKey(Schema.String),
  bullets: Schema.Array(Schema.String),
  technologies: Schema.optionalKey(Schema.Array(Schema.String)),
});

/**
 * The resume templates' shared data: a resume version's content placed into the templates' fields,
 * worded as the version states it; every template shows the same fields. Unknown keys are rejected
 * at every level.
 */
export const filledTemplateSchema = exactStruct({
  name: Schema.String,
  title: Schema.String,
  contact: exactStruct({
    email: Schema.String,
    phone: Schema.optionalKey(Schema.String),
    /** As the resume writes it, e.g. "https://github.com/user". */
    github: Schema.String,
  }),
  /** Markdown: text, inline formatting and links only. */
  summary: Schema.String,
  /** One entry per category line, e.g. category "Languages" (programming languages), items "TypeScript, Rust". */
  technologies: Schema.Array(exactStruct({ category: Schema.String, items: Schema.String })),
  employment: Schema.Array(templateJobSchema),
  /** Shown compactly; the Earlier Experience section is hidden when empty. */
  earlierEmployment: Schema.Array(templateJobSchema),
  education: exactStruct({
    degree: Schema.String,
    institution: Schema.String,
    period: Schema.String,
  }),
  /** Verbatim lines, e.g. "English — C1"; shown after Education. */
  languages: Schema.optionalKey(Schema.Array(Schema.String)),
});

/** A resume version's content in the resume templates' fields. */
export type FilledTemplate = typeof filledTemplateSchema.Type;

/**
 * The version does not fit the resume templates (they share one data shape): it lacks fields they
 * require (`missingFields`, as field paths such as "contact.github") or has sections they have no
 * place for (`unsupportedSections`, the version's headings).
 */
export class ResumeNotExportable extends Schema.TaggedError<ResumeNotExportable>()(
  "ResumeNotExportable",
  { missingFields: Schema.Array(Schema.String), unsupportedSections: Schema.Array(Schema.String) },
  { httpApiStatus: 422 },
) {}
