/**
 * Indeed job page metadata, a curated part of the page's `preloadedVJData` as published, as kept in
 * `jobs.meta`; job sources normalize it.
 * @packageDocumentation
 */
import { Schema } from "effect";

/** A job type label, e.g. suid "CF3CP" label "Jornada completa". */
export const indeedJobTypeSchema = Schema.Struct({ suid: Schema.String, label: Schema.String });

/** The header's remote work label, e.g. type "REMOTE_ALWAYS" text "Teletrabajo". */
export const indeedRemoteWorkSchema = Schema.Struct({ type: Schema.String, text: Schema.String });

/** An Indeed job page's metadata, as kept in `jobs.meta`. */
export const indeedJobMetaSchema = Schema.Struct({
  /** Stable source job key, independent of the host, e.g. "indeed:4258f583ef6a4733". */
  id: Schema.String,
  source: Schema.Literal("indeed"),
  /** The canonical `https://www.indeed.com/viewjob?jk=<jk>` URL. */
  url: Schema.String,
  title: Schema.String,
  /** The page marked the job expired at fetch time. */
  offline: Schema.Boolean,
  company: Schema.String,
  /** When the crawler last fetched the job page. */
  lastFetchedAt: Schema.DateTimeUtcFromString,
  /** The posting's country, ISO 3166-1 alpha-2, e.g. "ES"; not where candidates may live. */
  jobCountry: Schema.optional(Schema.String),
  /** Location text as written, e.g. "08028 Barcelona, Barcelona provincia". */
  formattedLocation: Schema.optional(Schema.String),
  remoteWorkModel: Schema.optional(indeedRemoteWorkSchema),
  jobTypes: Schema.Array(indeedJobTypeSchema),
  /** Indeed's salary figures as published, often its own estimate (`salarySource: "EXTRACTION"`). */
  salaryInfoModel: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
  /** Posting age text, e.g. "hace 30+ días". */
  age: Schema.optional(Schema.String),
  /** `jobDetailsSection.isJobExpired`, absent when the page has no job details section. */
  isJobExpired: Schema.optional(Schema.Boolean),
  showExpiredHeader: Schema.Boolean,
});

/** Indeed job page metadata. */
export type IndeedJobMeta = typeof indeedJobMetaSchema.Type;
