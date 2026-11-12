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

/** The kinds of page an import visits: a job page, or an index page listing links. */
export const pageKindSchema = Schema.Literals(["job", "index"]);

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
