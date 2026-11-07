/**
 * Side-effect-free resume export contracts and domain errors; shared by services and HTTP clients.
 * Error statuses apply when an error crosses the HTTP API.
 * @packageDocumentation
 */
import { Schema, SchemaTransformation } from "effect";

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

/** One role in the resume template. */
const templateJobSchema = exactStruct({
  company: Schema.String,
  title: Schema.String,
  period: Schema.String,
  /** One bullet per item. */
  description: Schema.Array(Schema.String),
  technologies: Schema.optionalKey(Schema.Array(Schema.String)),
});

/**
 * The resume template's data: a resume version's content placed into the template's fields,
 * worded as the version states it. Unknown keys are rejected at every level.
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
  skills: Schema.Array(exactStruct({ category: Schema.String, skills: Schema.String })),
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

/** A resume version's content in the resume template's fields. */
export type FilledTemplate = typeof filledTemplateSchema.Type;

/**
 * The version does not fit the resume template: it lacks fields the template requires
 * (`missingFields`, as field paths such as "contact.github") or has sections the template has no
 * place for (`unsupportedSections`, the version's headings).
 */
export class ResumeNotExportable extends Schema.TaggedError<ResumeNotExportable>()(
  "ResumeNotExportable",
  { missingFields: Schema.Array(Schema.String), unsupportedSections: Schema.Array(Schema.String) },
  { httpApiStatus: 422 },
) {}
