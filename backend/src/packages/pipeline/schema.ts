/**
 * Side-effect-free pipeline contracts: imports, job analyses, matches and the events pipeline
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
import {
  importUrlSchema,
  pageKindSchema,
  postingFactsSchema,
  submittedPostingSchema,
} from "#packages/postings/schema";
import { profileIdSchema, resumeIdSchema, resumeVersionIdSchema } from "#packages/profile/schema";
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
 * A resume version's analysis status: processing until its structured resume is stored, then
 * ready; failed when analysis ended without it.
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
 * A requested assessment's status: processing from when the user requests it, ready once its
 * criterion assessments are stored, failed when assessing ended without them. Requesting it again
 * retries a failed one. A match whose assessment was never requested has none (null).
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
  /** Null until an assessment is requested. */
  assessmentStatus: Schema.NullOr(assessmentStatusSchema),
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

/** Caller-generated import ID; reuse it when retrying the same submission. */
export const importIdSchema = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("ImportId"));

/** Identifies one import. */
export type ImportId = typeof importIdSchema.Type;

/**
 * An import page's key, unique within its import: a job page's job ID, or an index page's
 * canonical index key (see `Postings.identifyPage`).
 */
export const importPageKeySchema = Schema.NonEmptyString;

const countSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** What every import page shows: its key, URL, kind and the seed it was found from. */
const importPageFields = {
  key: importPageKeySchema,
  url: importUrlSchema,
  seedKey: importPageKeySchema,
};

/**
 * One page an import visits: a seed or a link found on an index page; or a submitted posting, a
 * seed that is stored instead of visited. Queued until visited (also while its visit runs); then
 * done (a job page or a submitted posting: its job, and whether this import recorded it in
 * the import log first; an index page: its links found, and how many of them were new to this
 * import) or failed with a safe error message.
 */
export const importPageSchema = Schema.Union([
  Schema.Struct({ ...importPageFields, kind: pageKindSchema, status: Schema.Literal("queued") }),
  Schema.Struct({
    ...importPageFields,
    kind: Schema.Literals(["job", "posting"]),
    status: Schema.Literal("done"),
    jobId: jobIdSchema,
    isNew: Schema.Boolean,
  }),
  Schema.Struct({
    ...importPageFields,
    kind: Schema.Literal("index"),
    status: Schema.Literal("done"),
    linksFound: countSchema,
    linksAdded: countSchema,
  }),
  Schema.Struct({
    ...importPageFields,
    kind: pageKindSchema,
    status: Schema.Literal("failed"),
    error: Schema.NonEmptyString,
  }),
]);

/** One page an import visits. */
export type ImportPage = typeof importPageSchema.Type;

/**
 * An import page's outcome, as counted: queued, failed, an index page read, or a job page done,
 * new to the import log or already imported.
 */
export const pageOutcomeSchema = Schema.Literals([
  "queued",
  "failed",
  "indexDone",
  "jobNew",
  "jobAlreadyImported",
]);

/** An import page's outcome. */
export type PageOutcome = typeof pageOutcomeSchema.Type;

/** Import pages by outcome. */
export const pageCountsSchema = Schema.Record(pageOutcomeSchema, countSchema);

/** Import pages by outcome. */
export type PageCounts = typeof pageCountsSchema.Type;

/**
 * One import as listed: running while any page is queued, finished otherwise; its page counts and
 * its seeds in submission order, each with the counts of the pages found from it (itself included).
 * Derived from its pages on every read.
 */
export const importSummarySchema = Schema.Struct({
  importId: importIdSchema,
  /** When the import was submitted. */
  createdAt: Schema.DateTimeUtcFromString,
  status: Schema.Literals(["running", "finished"]),
  counts: pageCountsSchema,
  seeds: Schema.Array(Schema.Struct({ page: importPageSchema, counts: pageCountsSchema })),
});

/** One import as listed. */
export type ImportSummary = typeof importSummarySchema.Type;

/**
 * Starts an import for a user supplied by the authenticated server: each URL is a job page or an
 * index page (e.g. a Djinni search) whose links are visited in turn. Each job is added to the
 * user's job list; classifying it against their ready resumes starts automatically afterwards.
 */
export const startImportInputSchema = Schema.Struct({
  userId: userIdSchema,
  importId: importIdSchema,
  urls: Schema.Array(importUrlSchema).check(Schema.isMinLength(1)),
});

/** A user's import submission. */
export type StartImportInput = typeof startImportInputSchema.Type;

/** The most submitted postings one import accepts. */
export const maxSubmittedPostings = 50;

/**
 * Starts an import of submitted postings for a user supplied by the authenticated server: each is
 * a job posting with its Job Markdown, from a site without a job scraper (see
 * `submittedPostingSchema`). Each job is added to the user's job list, as a URL import's.
 */
export const importPostingsInputSchema = Schema.Struct({
  userId: userIdSchema,
  importId: importIdSchema,
  postings: Schema.Array(submittedPostingSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maxSubmittedPostings),
  ),
});

/** A user's submission of postings. */
export type ImportPostingsInput = typeof importPostingsInputSchema.Type;

/** One of the user's imports. */
export const importRefSchema = Schema.Struct({ userId: userIdSchema, importId: importIdSchema });

/** One of the user's imports. */
export type ImportRef = typeof importRefSchema.Type;

/** List the authenticated user's newest imports. */
export const listImportsInputSchema = Schema.Struct({
  userId: userIdSchema,
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })),
});

/** Whose imports to list, and how many. */
export type ListImportsInput = typeof listImportsInputSchema.Type;

/** The user's imports, newest submission first. */
export const listImportsOutputSchema = Schema.Array(importSummarySchema);

/** A position in a seed's pages, from a page's `next`. */
export const importPagesCursorSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** A page of the pages found from one seed of the user's import, in discovery order. */
export const listImportPagesInputSchema = Schema.Struct({
  ...importRefSchema.fields,
  seedKey: importPageKeySchema,
  cursor: Schema.optional(importPagesCursorSchema),
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
});

/** Which seed's pages to read, and from where. */
export type ListImportPagesInput = typeof listImportPagesInputSchema.Type;

/** A page of a seed's import pages (the seed first); `next` reads the next one, null at the end. */
export const listImportPagesOutputSchema = Schema.Struct({
  items: Schema.Array(importPageSchema),
  next: Schema.NullOr(importPagesCursorSchema),
});

/** A page of a seed's import pages. */
export type ListImportPagesOutput = typeof listImportPagesOutputSchema.Type;

/** Some submitted URLs are neither job pages nor index pages of a supported site; nothing was imported. */
export class UnsupportedImportUrls extends Schema.TaggedError<UnsupportedImportUrls>()(
  "UnsupportedImportUrls",
  { urls: Schema.Array(Schema.String) },
  { httpApiStatus: 400 },
) {
  override get message() {
    return `Unsupported URLs: ${this.urls.join(", ")}`;
  }
}

/** Some submitted postings are on a supported job site; import those by URL. Nothing was imported. */
export class SupportedSiteImportUrls extends Schema.TaggedError<SupportedSiteImportUrls>()(
  "SupportedSiteImportUrls",
  { urls: Schema.Array(Schema.String) },
  { httpApiStatus: 400 },
) {
  override get message() {
    return `Import these by URL instead: ${this.urls.join(", ")}`;
  }
}

/**
 * Requests criterion assessments of the user's resume against one of their jobs: one per version
 * of the resume in scope for the job. Without waiting; each match shows its assessment status.
 */
export const assessJobMatchesInputSchema = Schema.Struct({
  userId: userIdSchema,
  resumeId: resumeIdSchema,
  jobId: jobIdSchema,
});

/** Which resume and job to assess. */
export type AssessJobMatchesInput = typeof assessJobMatchesInputSchema.Type;

/**
 * The job cannot be assessed against the resume: the resume is not the user's or has no analyzed
 * version in scope for the job, the user has not imported the job, or the user's matching
 * excludes it (deleted, trashed or archived). These cases are indistinguishable.
 */
export class JobNotAssessable extends Schema.TaggedError<JobNotAssessable>()(
  "JobNotAssessable",
  { resumeId: resumeIdSchema, jobId: jobIdSchema },
  { httpApiStatus: 409 },
) {}

/** The import is absent or not the user's; these cases are indistinguishable. */
export class ImportNotFound extends Schema.TaggedError<ImportNotFound>()(
  "ImportNotFound",
  { importId: importIdSchema },
  { httpApiStatus: 404 },
) {}
