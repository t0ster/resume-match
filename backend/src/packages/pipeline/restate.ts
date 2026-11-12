/**
 * Restate contracts of the pipeline: URL imports, job analysis and matching. Schemas and declared
 * failures only; `./restate.handlers` implements them.
 *
 * {@link JobImports}, keyed by user ID, holds the user's import batches and starts
 * {@link JobImportBatch} for each, after reading submitted searches through postings'
 * `JobFetching`; the batch reports its progress back to the user's object. The
 * batch fetches jobs through postings' `JobFetching`, records each import, publishes `JobImported`
 * and starts {@link JobAnalysis}, which computes what is absent through {@link JobAnalysisSteps}, one
 * durable step per invocation, so one step's retry never interrupts another.
 * {@link JobMatching} computes each match's results the same way, serialized per pair by
 * {@link PairMatching}; {@link MatchingTriggers} starts pairs as their inputs become ready.
 *
 * Database failures are defects, which Restate retries; declared failures are final.
 */
export * as PipelineRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema, Struct } from "effect";

import { userIdSchema } from "#lib/auth";
import { modelErrorSchema } from "#lib/llm/errors";
import { jobClassifierIdSchema, matchClassifierIdSchema } from "#packages/classify/schema";
import {
  profileIdSchema,
  resumeVersionAddedSchema,
  resumeVersionIdSchema,
} from "#packages/profile/schema";
import { jobIdSchema, StructuredJobEvidenceNotFound } from "#packages/structured-job/schema";

import {
  importBatchIdSchema,
  importBatchSchema,
  importUrlsInputSchema,
  listImportsOutputSchema,
} from "./schema";

/** Failures of computing a structured job. */
export const structureJobError = Schema.Union([
  ...modelErrorSchema.members,
  StructuredJobEvidenceNotFound,
]);

/** Failures of computing a structured job. */
export type StructureJobError = typeof structureJobError.Type;

/** Computes a stored job's absent analysis results, each its own invocation. */
export const JobAnalysisSteps = Restate.service(
  "JobAnalysisSteps",
  {
    /** Extracts and stores the job's structured job, unless stored. */
    structureJob: Restate.handler({
      input: jobIdSchema,
      success: Schema.Void,
      error: structureJobError,
    }),
    /** Computes and stores one job classifier result, unless stored. */
    classifyJob: Restate.handler({
      input: Schema.Struct({
        jobId: jobIdSchema,
        classifier: jobClassifierIdSchema,
      }),
      success: Schema.Void,
      error: modelErrorSchema,
    }),
  },
  { ingressPrivate: true },
);

/**
 * Analyzes stored postings, keyed by job ID: one job's requests run one at a time, so concurrent
 * requests never compute (and pay for) the same results twice.
 */
export const JobAnalysis = Restate.object(
  "JobAnalysis",
  {
    /**
     * Computes the job's absent structured job and job classifier results, independently of each
     * other; failures stay visible as missing results, and a later request computes them again.
     */
    analyze: Restate.handler({ input: Schema.Void, success: Schema.Void }),
  },
  { ingressPrivate: true },
);

/** Operators' recovery of missing job analyses. */
export const JobAnalysisBackfill = Restate.service("JobAnalysisBackfill", {
  /**
   * Sends `JobAnalysis.analyze` for at most `limit` stored postings with an incomplete analysis
   * (no structured job or a missing job classifier result), in job ID order after `afterJobId`.
   * Each send may make paid model calls, and dispatch is asynchronous: `jobs` counts sends, not
   * finished analyses. `next` resumes the scan; null when no postings are left. With `dryRun`,
   * sends nothing and reports what would be sent.
   */
  analyzeMissing: Restate.handler({
    input: Schema.Struct({
      limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 })),
      afterJobId: Schema.optional(jobIdSchema),
      dryRun: Schema.optional(Schema.Boolean),
    }),
    success: Schema.Struct({
      jobs: Schema.Number,
      /** Of `jobs`: those without a structured job. */
      missingStructured: Schema.Number,
      /** Of `jobs`: missing job classifier results, summed. */
      missingClassifierResults: Schema.Number,
      next: Schema.NullOr(jobIdSchema),
    }),
  }),
});

/** One resume version and one job, with the version's owner: the unit {@link PairMatching} serializes. */
export const matchPairSchema = Schema.Struct({
  resumeVersionId: resumeVersionIdSchema,
  jobId: jobIdSchema,
  profileId: profileIdSchema,
});

/** One resume version, one job and the version's owner. */
export type MatchPair = typeof matchPairSchema.Type;

/** Computes a resume version's absent results for a prepared job, each its own invocation. */
export const JobMatching = Restate.service(
  "JobMatching",
  {
    /**
     * Matches a ready resume version against the job's structured job and stores the criterion
     * assessments, unless stored. The match is processing meanwhile, and failed
     * when matching ends without storing them.
     */
    assessCriterions: Restate.handler({
      input: matchPairSchema,
      success: Schema.Void,
      error: modelErrorSchema,
    }),
    /** Computes and stores one match classifier result, unless stored. */
    classifyMatch: Restate.handler({
      input: Schema.Struct({ ...matchPairSchema.fields, classifier: matchClassifierIdSchema }),
      success: Schema.Void,
      error: modelErrorSchema,
    }),
  },
  { ingressPrivate: true },
);

/**
 * Matches one resume version against one prepared job, keyed by the pair
 * (`JSON.stringify([resumeVersionId, jobId])`): one pair's invocations run one at a time, so
 * concurrent triggers never compute the same results at once, and one pair's failure never
 * affects another pair.
 */
export const PairMatching = Restate.object(
  "PairMatching",
  {
    /**
     * Computes the pair's absent results: criterion assessments (also retrying failed ones) and
     * each missing match classifier result. Failures stay visible on the stored match.
     */
    matchMissing: Restate.handler({ input: matchPairSchema, success: Schema.Void }),
  },
  { ingressPrivate: true },
);

/**
 * Runs one import batch: finds or fetches each URL's posting, records the import, publishes
 * `JobImported` and starts the job's analysis (`JobAnalysis.analyze`); an already analyzed job is
 * then matched against the user's resumes ready at that point (others once analyzed). A URL is
 * ready once its import is recorded, failed if finding the job failed; matching failures are not
 * reported. A defect stops the batch as failed.
 */
export const JobImportBatch = Restate.service(
  "JobImportBatch",
  {
    /** Imports the batch's URLs and starts matching imported jobs; reports to {@link JobImports}. */
    run: Restate.handler({
      input: Schema.Struct({ userId: userIdSchema, batch: importBatchSchema }),
      success: Schema.Void,
    }),
  },
  { ingressPrivate: true },
);

/**
 * Structures resume versions, keyed by resume version ID: one version's requests run one at a
 * time. Reachable through ingress, so operators can re-send a `ResumeVersionAdded`.
 */
export const ResumeAnalysis = Restate.object("ResumeAnalysis", {
  /**
   * Checks that the version belongs to `profileId` and has ready text, doing nothing otherwise;
   * then structures it unless its analysis is ready (also retrying a failed one), and, once ready,
   * starts `MatchingTriggers.matchResumeVersion`, also when the analysis already existed.
   */
  onResumeVersionAdded: Restate.handler({ input: resumeVersionAddedSchema, success: Schema.Void }),
});

/**
 * Starts matching when either side of a pair becomes ready: a resume version's analysis
 * (`matchResumeVersion`) or an imported job's structured job (`matchJob`, sent right after the
 * structured job is stored).
 */
export const MatchingTriggers = Restate.service("MatchingTriggers", {
  /**
   * Starts matching the analyzed resume version against one page of its profile's imported jobs
   * that have their structured job (after `afterJobId`), then sends the next page to itself;
   * `PairMatching.matchMissing` skips complete pairs and retries failed or incomplete ones.
   */
  matchResumeVersion: Restate.handler({
    input: Schema.Struct({
      resumeVersionId: resumeVersionIdSchema,
      afterJobId: Schema.NullOr(jobIdSchema),
    }),
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
  /**
   * Starts matching the job against the ready resumes, without a match yet, of one page of profiles
   * that imported it (after `afterProfileId`), then sends the next page to itself. Matching
   * computes only absent results, one pair at a time, so overlapping chains are harmless.
   */
  matchJob: Restate.handler({
    input: Schema.Struct({ jobId: jobIdSchema, afterProfileId: Schema.NullOr(profileIdSchema) }),
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
});

/** A user's URL import batches, keyed by user ID. */
export const JobImports = Restate.object("JobImports", {
  /**
   * Reads the submitted searches into their job page URLs (a search that cannot be read, or lists
   * no jobs, is failed at its URL), lists the batch, starts importing its pending URLs, and returns
   * the batch without waiting for them. Resubmitting a listed batch ID starts nothing and returns
   * the listed batch.
   */
  importUrls: Restate.handler({
    input: importUrlsInputSchema.mapFields(Struct.omit(["userId"])),
    success: importBatchSchema,
  }),
  /** The user's batches, newest submission first: pending, and recently completed. */
  listImports: Restate.shared(
    Restate.handler({ input: Schema.Void, success: listImportsOutputSchema }),
  ),
  /**
   * Replaces a batch's outcomes while it has pending URLs; a completed batch cannot regress and is
   * removed a day after it completes.
   */
  saveProgress: Restate.handler({
    input: importBatchSchema,
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
  /** Removes a batch from the user's list; sent only by `saveProgress`, delayed. */
  removeBatch: Restate.handler({
    input: importBatchIdSchema,
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
});
