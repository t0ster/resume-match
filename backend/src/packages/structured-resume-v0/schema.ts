/**
 * Side-effect-free legacy candidate profile contracts.
 * @packageDocumentation
 */
import { Schema } from "effect";

import type { MarkdownWithMeta } from "#lib/markdown";

/** Caller-supplied candidate metadata; source-specific fields are preserved. */
export type CandidateMetadata = Record<string, unknown>;

const candidateProfileSchema = Schema.Struct({
  /** Caller-supplied candidate metadata such as country or languages. */
  metadata: Schema.Record(Schema.String, Schema.Unknown),
  experience: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      employer: Schema.String,
      title: Schema.String,
      /** "YYYY-MM" or "YYYY", per `datePrecision`. */
      startDate: Schema.String,
      /** Same format as `startDate`; null for a current role. */
      endDate: Schema.NullOr(Schema.String),
      datePrecision: Schema.Literals(["year", "month"]),
      evidenceIds: Schema.Array(Schema.String),
    }),
  ),
  skills: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      experienceIds: Schema.Array(Schema.String),
      evidenceIds: Schema.Array(Schema.String),
    }),
  ),
  /** Evidence quotes by evidence ID. */
  evidence: Schema.Record(Schema.String, Schema.Struct({ quote: Schema.String })),
});

/** A legacy candidate profile inferred from its output schema. */
export type CandidateProfile = typeof candidateProfileSchema.Type;

export interface ExtractCandidateProfileInput {
  /** Resume Markdown and separate candidate metadata. */
  resume: MarkdownWithMeta<CandidateMetadata>;
}

/** An extracted evidence quote is blank or not an exact substring of the resume Markdown. */
export class CandidateProfileEvidenceNotFound extends Schema.TaggedError<CandidateProfileEvidenceNotFound>()(
  "CandidateProfileEvidenceNotFound",
  { quote: Schema.String },
) {
  override get message() {
    return "Candidate profile evidence not found in resume Markdown";
  }
}
