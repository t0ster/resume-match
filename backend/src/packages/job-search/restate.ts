/**
 * Restate contracts of job search: URL imports and matching. Schemas and declared failures
 * only; `./restate.handlers` implements them.
 *
 * {@link JobImports}, keyed by user ID, holds the user's import batches and starts
 * {@link JobImportBatch} for each; the batch reports its progress back to the user's object. The
 * batch fetches jobs through job-catalog's `JobFetching` and saves them to the job list.
 * {@link JobMatching} computes each resume's results, one step per call, so one step's retry never
 * interrupts another. {@link MatchRecomputation} recomputes one match on request.
 * {@link JobListSync} keeps the job list's copy of catalog job facts and job analyses current from
 * job-catalog's `JobChanged` and job-analysis's `JobAnalysisChanged` events, and starts matching
 * a saved job once it has its structured job.
 *
 * Database failures are defects, which Restate retries; declared failures are final.
 */
export * as JobSearchRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema, Struct } from "effect";

import { userIdSchema } from "#lib/auth";
import { modelErrorSchema } from "#lib/llm";
import { matchClassifierIdSchema } from "#packages/classify/schema";
import { jobAnalysisChangedSchema } from "#packages/job-analysis/schema";
import { jobChangedSchema } from "#packages/job-catalog/schema";
import {
  profileIdSchema,
  ResumeNotFound,
  ResumeNotReady,
  resumeReadySchema,
  resumeVersionIdSchema,
} from "#packages/profile/schema";
import { jobIdSchema } from "#packages/structured-job/schema";

import {
  importBatchIdSchema,
  importBatchSchema,
  importUrlsInputSchema,
  importUrlsOutputSchema,
  JobNotPrepared,
  listImportsOutputSchema,
  recomputeMatchInputSchema,
} from "./schema";

/** Some results of matching a job against resumes could not be computed; others are stored. */
export class MatchingIncomplete extends Schema.TaggedError<MatchingIncomplete>()(
  "MatchingIncomplete",
  {
    /** Matching steps that failed. */
    failed: Schema.Number,
    /** Matching steps run. */
    total: Schema.Number,
    /** Each failed step's error. */
    errors: Schema.Array(modelErrorSchema),
  },
) {}

/** Computes a resume version's absent results for a prepared job, each its own invocation. */
export const JobMatching = Restate.service(
  "JobMatching",
  {
    /**
     * Matches a ready resume version against the job's structured job and stores the criterion
     * assessments, unless stored or `recompute`. The match is processing meanwhile, and failed
     * when matching ends without storing them.
     */
    assessCriterions: Restate.handler({
      input: Schema.Struct({
        resumeVersionId: resumeVersionIdSchema,
        jobId: jobIdSchema,
        recompute: Schema.Boolean,
      }),
      success: Schema.Void,
      error: modelErrorSchema,
    }),
    /** Computes and stores one match classifier result, unless stored or `recompute`. */
    classifyMatch: Restate.handler({
      input: Schema.Struct({
        resumeVersionId: resumeVersionIdSchema,
        jobId: jobIdSchema,
        classifier: matchClassifierIdSchema,
        recompute: Schema.Boolean,
      }),
      success: Schema.Void,
      error: modelErrorSchema,
    }),
  },
  { ingressPrivate: true },
);

/** One resume version and one job: the unit {@link PairMatching} serializes. */
export const matchPairSchema = Schema.Struct({
  resumeVersionId: resumeVersionIdSchema,
  jobId: jobIdSchema,
});

/** One resume version and one job. */
export type MatchPair = typeof matchPairSchema.Type;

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
    /** Recomputes every result of the pair, replacing stored ones. */
    recompute: Restate.handler({
      input: matchPairSchema,
      success: Schema.Void,
      error: MatchingIncomplete,
    }),
  },
  { ingressPrivate: true },
);

/**
 * Runs one import batch: finds or fetches each URL's job and saves it to the user's job list; an
 * already analyzed job is then matched against the user's resumes ready at that point (others once
 * analyzed). A URL is ready once its job is saved, failed if finding the job failed; matching
 * failures are not reported. A defect stops the batch as failed.
 */
export const JobImportBatch = Restate.service(
  "JobImportBatch",
  {
    /** Imports the batch's URLs and starts matching saved jobs; reports to {@link JobImports}. */
    run: Restate.handler({
      input: Schema.Struct({ userId: userIdSchema, batch: importBatchSchema }),
      success: Schema.Void,
    }),
  },
  { ingressPrivate: true },
);

/**
 * Starts matching when either side of a pair becomes ready: a resume (`onResumeReady`) or a saved
 * job's structured job (`fanOutMatching`, started by `JobListSync.onJobAnalysisChanged`).
 * `onResumeReady` is reachable through ingress, so operators can re-send or backfill a `ResumeReady`.
 */
export const MatchingTriggers = Restate.service("MatchingTriggers", {
  /**
   * Checks that the event names a ready, non-deleted resume version of that user, doing nothing
   * otherwise; then lists the user's saved, non-deleted jobs (trashed included) that have their
   * structured job and starts matching each pair without waiting.
   */
  onResumeReady: Restate.handler({ input: resumeReadySchema, success: Schema.Void }),
  /**
   * Starts matching the job against the ready resumes of one page of profiles with the job saved
   * (not deleted, trashed included, after `afterProfileId`) that have no match yet, then sends the
   * next page to itself; after the last page's sends, records the fan-out as completed. Matching
   * computes only absent results, one pair at a time, so overlapping chains are harmless.
   */
  fanOutMatching: Restate.handler({
    input: Schema.Struct({ jobId: jobIdSchema, afterProfileId: Schema.NullOr(profileIdSchema) }),
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
});

/** A user's URL import batches, keyed by user ID. */
export const JobImports = Restate.object("JobImports", {
  /**
   * Starts importing URLs and returns without waiting; the batch is listed at once. Resubmitting
   * a listed batch ID starts nothing; the first submission's URLs win.
   */
  importUrls: Restate.handler({
    input: importUrlsInputSchema.mapFields(Struct.omit(["userId"])),
    success: importUrlsOutputSchema,
  }),
  /** The user's batches, newest submission first: running, and recently completed or failed. */
  listImports: Restate.shared(
    Restate.handler({ input: Schema.Void, success: listImportsOutputSchema }),
  ),
  /**
   * Replaces a running batch's progress; finished batches cannot regress, and are removed a day
   * after they finish.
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

/**
 * Matches one prepared job against one of the user's ready resumes on request: saves the job to
 * the user's job list, then recomputes its criterion assessments and every match classifier
 * result through {@link PairMatching}, replacing stored ones, unlike an import batch.
 */
export const MatchRecomputation = Restate.service("MatchRecomputation", {
  /** Checks the resume and the job, saves the job to the job list, then starts `run` without waiting. */
  start: Restate.handler({
    input: recomputeMatchInputSchema,
    success: Schema.Void,
    error: Schema.Union([ResumeNotFound, ResumeNotReady, JobNotPrepared]),
  }),
  /**
   * Rechecks the resume and the job, then recomputes every result and returns once each is
   * stored; the last computation wins.
   */
  run: Restate.handler({
    input: recomputeMatchInputSchema,
    success: Schema.Void,
    error: Schema.Union([ResumeNotFound, ResumeNotReady, JobNotPrepared, MatchingIncomplete]),
    options: { ingressPrivate: true },
  }),
});

/** Keeps job-search's copy of each catalog job's list facts and analysis current. */
export const JobListSync = Restate.service(
  "JobListSync",
  {
    /** Stores the event's job facts unless a stored copy has the same or a higher posting revision. */
    onJobChanged: Restate.handler({ input: jobChangedSchema, success: Schema.Void }),
    /**
     * Stores the event's analysis unless a stored copy has the same or a higher analysis revision;
     * then, while the copy has its structured job and its matching fan-out has not completed,
     * starts `MatchingTriggers.fanOutMatching` for the job.
     */
    onJobAnalysisChanged: Restate.handler({
      input: jobAnalysisChangedSchema,
      success: Schema.Void,
    }),
  },
  { ingressPrivate: true },
);
