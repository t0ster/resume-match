/**
 * Side-effect-free job catalog operation contracts; shared by the service and HTTP clients. Jobs
 * are global: one stored job per job ID, owned by job-catalog.
 * @packageDocumentation
 */
import { Schema, Struct } from "effect";

import { jobClassifierResultsSchema } from "#packages/classify/schema";
import { jobSchema } from "#packages/structured-job/schema";

/** One stored job as a job picker lists it. */
export const jobSummarySchema = jobSchema.mapFields(
  Struct.pick(["id", "title", "company", "datePosted"]),
);

/** One stored job as a job picker lists it. */
export type JobSummary = typeof jobSummarySchema.Type;

/** Temporary, for debugging: the 100 latest stored jobs, newest posting first. */
export const listLatestJobsOutputSchema = Schema.Array(jobSummarySchema);

/** An http(s) URL of a job page, as imports and job preparation accept it. */
export const importUrlSchema = Schema.URLFromString.check(
  Schema.makeFilter((url) => url.protocol === "http:" || url.protocol === "https:", {
    expected: "an http(s) URL",
  }),
);

/**
 * Prepare the job at a URL, without a user or matching: find or fetch it, then compute its absent
 * structured job and job classifier results.
 */
export const prepareJobInputSchema = Schema.Struct({
  /** Caller-generated; reuse it when retrying the same request, so preparation starts once. */
  requestId: Schema.NonEmptyString,
  url: importUrlSchema,
});

/** A job page URL to prepare, with the caller's request ID for retries. */
export type PrepareJobInput = typeof prepareJobInputSchema.Type;

/**
 * A stored job was written: its list facts as persisted at `revision`, which every write
 * increments. Sent after every write step, and again by backfill; a consumer keeps the highest
 * revision, so repeated and out-of-order events are harmless.
 */
export const jobChangedSchema = Schema.Struct({
  jobId: jobSchema.fields.id,
  revision: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
  job: Schema.Struct({
    ...Struct.pick(jobSchema.fields, [
      "title",
      "company",
      "url",
      "datePosted",
      "lastFetchedAt",
      "offline",
      "salary",
      "employmentType",
      "locationTypes",
      "candidateCountries",
    ]),
    /** The job has its structured job: prepared for matching. */
    prepared: Schema.Boolean,
    /** Job classifier results so far. */
    classifierResults: jobClassifierResultsSchema,
  }),
});

/** A stored job's list facts as of one revision. */
export type JobChanged = typeof jobChangedSchema.Type;
