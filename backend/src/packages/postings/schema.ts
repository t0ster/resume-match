/**
 * Side-effect-free postings operation contracts; shared by the service and HTTP clients. Postings
 * are global: one stored job posting per job ID, owned by postings.
 * @packageDocumentation
 */
import { Schema, Struct } from "effect";

import { type JobId, jobSchema } from "#packages/structured-job/schema";

/** A job posting from a job source, shared by every user: posting facts and Job Markdown. */
export const postingSchema = jobSchema.mapFields(Struct.omit(["id"]));

/** A job posting from a job source, shared by every user. */
export type Posting = typeof postingSchema.Type;

/** A posting's list facts: everything but the Markdown body. */
export const postingFactsSchema = postingSchema.mapFields(Struct.omit(["markdown"]));

/** A posting's list facts. */
export type PostingFacts = typeof postingFactsSchema.Type;

/** A stored posting with its identity and revision. */
export const storedPostingSchema = Schema.Struct({
  jobId: jobSchema.fields.id,
  /** Incremented by every write; orders copies of the posting. */
  revision: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
  posting: postingSchema,
});

/** A stored posting with its identity and revision. */
export type StoredPosting = typeof storedPostingSchema.Type;

/** Temporary, for debugging: the 100 latest stored postings, newest posting first. */
export const listLatestJobsOutputSchema = Schema.Array(storedPostingSchema);

/** An http(s) URL of a job page, as imports accept it. */
export const importUrlSchema = Schema.URLFromString.check(
  Schema.makeFilter((url) => url.protocol === "http:" || url.protocol === "https:", {
    expected: "an http(s) URL",
  }),
);

/**
 * A job posting submitted with its Job Markdown instead of crawled, e.g. from a site without a job
 * scraper. Its job ID comes from `externalId` when given (the site's own ID), else from its
 * normalized URL (see `Postings.submittedJobId`). Absent facts are not stated; an absent
 * `datePosted` is the submission time; an absent salary is extracted from the Job Markdown.
 */
export const submittedPostingSchema = Schema.Struct({
  markdown: Schema.NonEmptyString,
  metadata: Schema.Struct({
    url: importUrlSchema,
    /** The job's ID on its site, e.g. `{ site: "epam", id: "blt00cfv5m05vf7ld7x" }`. */
    externalId: Schema.optional(
      Schema.Struct({
        site: Schema.String.check(Schema.isPattern(/^[a-z0-9-]+$/)),
        id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9._~-]+$/)),
      }),
    ),
    title: jobSchema.fields.title,
    company: jobSchema.fields.company,
    datePosted: Schema.optional(jobSchema.fields.datePosted),
    offline: Schema.optional(jobSchema.fields.offline),
    salary: Schema.optional(jobSchema.fields.salary),
    employmentType: Schema.optional(jobSchema.fields.employmentType),
    locationTypes: Schema.optional(jobSchema.fields.locationTypes),
    candidateCountries: Schema.optional(jobSchema.fields.candidateCountries),
  }),
});

/** A job posting submitted with its Job Markdown. */
export type SubmittedPosting = typeof submittedPostingSchema.Type;

/**
 * The kinds of page an import has: a job page, an index page listing links, or a submitted
 * posting (never visited: its job comes with the submission).
 */
export const pageKindSchema = Schema.Literals(["job", "index", "posting"]);

/** A kind of import page. */
export type PageKind = typeof pageKindSchema.Type;

/**
 * What an import URL addresses, keyed so URL variants of one page share the key: a job page by its
 * job ID, an index page by its site's canonical index key.
 */
export type ImportPageIdentity =
  | { readonly kind: "job"; readonly key: JobId }
  | { readonly kind: "index"; readonly key: string };

/** No job with this ID is stored. */
export class JobNotFound extends Schema.TaggedError<JobNotFound>()("JobNotFound", {
  jobId: jobSchema.fields.id,
}) {}
