/**
 * Side-effect-free pipeline contracts: URL imports, job analyses, matches and the events pipeline
 * publishes; shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { Schema, Struct } from "effect";

import { userIdSchema } from "#lib/auth";
import { yearMonthSchema } from "#lib/dates";
import {
  jobClassifierResultsSchema,
  matchClassifierResultsSchema,
} from "#packages/classify/schema";
import { assessmentSchema } from "#packages/matching-core/schema";
import { importUrlSchema, postingFactsSchema } from "#packages/postings/schema";
import { profileIdSchema, resumeVersionIdSchema } from "#packages/profile/schema";
import {
  jobCriterionSchema,
  jobIdSchema,
  structuredJobSchema,
} from "#packages/structured-job/schema";
import { structuredResumeSchema } from "#packages/structured-resume/schema";

const revisionSchema = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1));

// ---------- job analyses ----------

/** A job's stored analysis: its structured job and job classifier results so far. */
export const jobAnalysisSchema = Schema.Struct({
  jobId: jobIdSchema,
  revision: revisionSchema,
  /** Null until extracted. */
  structured: Schema.NullOr(structuredJobSchema),
  /** Job classifier results so far. */
  classifiers: jobClassifierResultsSchema,
});

/** A job's stored analysis. */
export type JobAnalysis = typeof jobAnalysisSchema.Type;

/**
 * Event: a job's analysis was written; its job classifier results as persisted at `revision`,
 * which every write increments. Sent after every analysis write step (also when it skipped its
 * write); a consumer keeps the highest revision, so repeated and out-of-order events are harmless.
 */
export const jobAnalysisChangedSchema = jobAnalysisSchema.mapFields(Struct.omit(["structured"]));

/** A job's job classifier results as of one revision. */
export type JobAnalysisChanged = typeof jobAnalysisChangedSchema.Type;

// ---------- resume analyses ----------

/**
 * A job's or resume version's analysis status: processing until its structured resume is stored,
 * then ready; failed when analysis ended without it.
 */
export const analysisStatusSchema = Schema.Literals(["processing", "ready", "failed"]);

/** An analysis status. */
export type AnalysisStatus = typeof analysisStatusSchema.Type;

/** A resume version's stored analysis. */
export const resumeAnalysisSchema = Schema.Struct({
  resumeVersionId: resumeVersionIdSchema,
  profileId: profileIdSchema,
  status: analysisStatusSchema,
  /** Null until ready. */
  structured: Schema.NullOr(structuredResumeSchema),
});

/** A resume version's stored analysis. */
export type ResumeAnalysis = typeof resumeAnalysisSchema.Type;

// ---------- matches ----------

/**
 * A match's assessment status: processing from when matching starts, ready once its criterion
 * assessments are stored, failed when matching ended without them. A later import or job matching
 * retries a failed match.
 */
export const assessmentStatusSchema = Schema.Literals(["processing", "ready", "failed"]);

/** A match's assessment status. */
export type AssessmentStatus = typeof assessmentStatusSchema.Type;

/** Criterion counts by importance and assessment. */
export const matchSummarySchema = Schema.Record(
  jobCriterionSchema.fields.importance,
  Schema.Record(
    assessmentSchema,
    Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  ),
);

/** Criterion counts by importance and assessment. */
export type MatchSummary = typeof matchSummarySchema.Type;

/**
 * Event: a match was created or written; what a list shows of it, as persisted at `revision`,
 * which every write increments. Sent after every match write step; a consumer keeps the highest
 * revision.
 */
export const matchChangedSchema = Schema.Struct({
  profileId: profileIdSchema,
  resumeVersionId: resumeVersionIdSchema,
  jobId: jobIdSchema,
  revision: revisionSchema,
  assessmentStatus: assessmentStatusSchema,
  /** Month of the assessments; null while they are absent. */
  asOf: Schema.NullOr(yearMonthSchema),
  /** Null while assessments are absent. */
  summary: Schema.NullOr(matchSummarySchema),
  /** Match classifier results; empty until any are stored. */
  classifiers: matchClassifierResultsSchema,
});

/** A match's list facts as of one revision. */
export type MatchChanged = typeof matchChangedSchema.Type;

// ---------- imports ----------

/**
 * Event: an import found a job for a profile; the posting's list facts as of `revision`.
 */
export const jobImportedSchema = Schema.Struct({
  profileId: profileIdSchema,
  jobId: jobIdSchema,
  revision: revisionSchema,
  posting: postingFactsSchema,
});

/** An import found a job for a profile. */
export type JobImported = typeof jobImportedSchema.Type;

/** Caller-generated import batch ID; reuse it when retrying the same submission. */
export const importBatchIdSchema = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("ImportBatchId"),
);

/** Identifies one import batch, not an individual execution attempt. */
export type ImportBatchId = typeof importBatchIdSchema.Type;

/**
 * One URL of an import batch: pending until its job is found, imported with the job ID, or failed
 * with a safe error message (also when an internal failure stopped the batch).
 */
export const importOutcomeSchema = Schema.Union([
  Schema.Struct({ url: importUrlSchema, status: Schema.Literal("pending") }),
  Schema.Struct({ url: importUrlSchema, status: Schema.Literal("imported"), jobId: jobIdSchema }),
  Schema.Struct({
    url: importUrlSchema,
    status: Schema.Literal("failed"),
    error: Schema.NonEmptyString,
  }),
]);

/** One URL of an import batch. */
export type ImportOutcome = typeof importOutcomeSchema.Type;

/**
 * Import URLs for a user supplied by the authenticated server; a URL may be a search, whose job
 * page URLs are imported in its place. Each job is added to the user's
 * job list; matching against their ready resumes starts automatically afterwards.
 */
export const importUrlsInputSchema = Schema.Struct({
  userId: userIdSchema,
  batchId: importBatchIdSchema,
  urls: Schema.Array(importUrlSchema).check(Schema.isMinLength(1)),
});

/** A user's URL import submission. */
export type ImportUrlsInput = typeof importUrlsInputSchema.Type;

/** An import batch: complete once no URL is pending. */
export const importBatchSchema = Schema.Struct({
  batchId: importBatchIdSchema,
  /** When the batch was submitted. */
  createdAt: Schema.DateTimeUtcFromString,
  /**
   * One outcome per distinct URL, in submission order; a read search is replaced by its job page
   * URLs not already in the batch, and a search that cannot be read stays, failed.
   */
  urls: Schema.Array(importOutcomeSchema),
});

/** User-visible progress of one import batch. */
export type ImportBatch = typeof importBatchSchema.Type;

/** List visible imports for an authenticated user. */
export const listImportsInputSchema = Schema.Struct({ userId: userIdSchema });

/** Whose import batches to list. */
export type ListImportsInput = typeof listImportsInputSchema.Type;

/** Visible import batches, newest submission first; this is not a permanent activity history. */
export const listImportsOutputSchema = Schema.Array(importBatchSchema);
