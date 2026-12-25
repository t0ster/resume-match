/**
 * Restate contracts of the pipeline: imports, job analysis and matching. Schemas and declared
 * failures only; `./restate.handlers` implements them.
 *
 * {@link Imports} stores each import and its pages in Postgres and visits each page in its own
 * invocation: an index page through postings' `JobFetching.readIndexPage`, adding its links as new
 * pages; a job page through `JobFetching.findOrFetchJob`, recording the import, publishing
 * `JobImported` and starting {@link JobAnalysis}, which computes absent job classifier results
 * through {@link JobAnalysisSteps}, one durable step per invocation, so one step's retry never
 * interrupts another; the structured job is extracted on the job's first requested assessment.
 * {@link JobMatching} computes each match's results the same way, serialized per pair by
 * {@link PairMatching}; {@link MatchingTriggers} starts classifying pairs as their inputs become
 * ready.
 *
 * Database failures are defects, which Restate retries; declared failures are final.
 */
export * as PipelineRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema, Struct } from "effect";

import { userIdSchema } from "#lib/auth";
import { modelErrorSchema } from "#lib/llm/errors";
import { jobClassifierIdSchema, matchClassifierIdSchema } from "#packages/classify/schema";
import { importUrlSchema, pageKindSchema, submittedPostingSchema } from "#packages/postings/schema";
import {
  profileIdSchema,
  resumeVersionAddedSchema,
  resumeVersionIdSchema,
} from "#packages/profile/schema";
import { jobIdSchema, StructuredJobEvidenceNotFound } from "#packages/structured-job/schema";

import { importIdSchema, importPageKeySchema } from "./schema";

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
     * Computes the job's absent job classifier results, independently of each other; failures
     * stay visible as missing results, and a later request computes them again.
     */
    analyze: Restate.handler({ input: Schema.Void, success: Schema.Void }),
    /**
     * Extracts the job's structured job unless stored; whether it is stored afterwards. A failure
     * leaves it absent, and a later request extracts it again.
     */
    structure: Restate.handler({ input: Schema.Void, success: Schema.Boolean }),
  },
  { ingressPrivate: true },
);

/** Operators' recovery of missing job analyses. */
export const JobAnalysisBackfill = Restate.service("JobAnalysisBackfill", {
  /**
   * Sends `JobAnalysis.analyze` for at most `limit` stored postings with an incomplete analysis
   * (a missing job classifier result), in job ID order after `afterJobId`.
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

/** Computes a resume version's absent results for a job, each its own invocation. */
export const JobMatching = Restate.service(
  "JobMatching",
  {
    /**
     * Assesses a ready resume version against the job's structured job, extracting it first when
     * absent, and stores the criterion assessments, unless stored. The match is processing
     * meanwhile, and failed when assessing ends without storing them.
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

/** The {@link PairMatching} key of a pair. */
export const pairKey = ({ resumeVersionId, jobId }: MatchPair) =>
  JSON.stringify([resumeVersionId, jobId]);

/**
 * Matches one resume version against one job, keyed by the pair ({@link pairKey}): one pair's invocations run one at a time, so
 * concurrent triggers never compute the same results at once, and one pair's failure never
 * affects another pair.
 */
export const PairMatching = Restate.object("PairMatching", {
  /**
   * Computes the pair's missing match classifier results. Failures stay visible as missing
   * results.
   */
  classifyMissing: Restate.handler({
    input: matchPairSchema,
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
  /**
   * Computes the pair's criterion assessments unless stored, also retrying failed ones. Sent
   * through ingress by `Pipeline.assessJobMatches`, after ownership checks. The failure stays visible
   * on the stored match.
   */
  assessMissing: Restate.handler({ input: matchPairSchema, success: Schema.Void }),
});

/**
 * Structures resume versions, keyed by resume version ID: one version's requests run one at a
 * time. Reachable through ingress, so operators can re-send a `ResumeVersionAdded`.
 */
export const ResumeAnalysis = Restate.object("ResumeAnalysis", {
  /**
   * Checks that the version belongs to `profileId`, has ready text and is matchable, doing nothing otherwise;
   * then structures it unless its analysis is ready (also retrying a failed one), and, once ready,
   * starts `MatchingTriggers.classifyResumeVersion`, also when the analysis already existed.
   */
  onResumeVersionAdded: Restate.handler({ input: resumeVersionAddedSchema, success: Schema.Void }),
});

/**
 * Starts classifying pairs when a resume version's analysis is ready (`classifyResumeVersion`) or
 * jobs come back into a profile's matching (`classifyJobs`); an import classifies its job itself.
 * Every handler skips jobs the profile's matching excludes (`JobExclusions`). Assessments start
 * only on request (`PairMatching.assessMissing`).
 */
export const MatchingTriggers = Restate.service("MatchingTriggers", {
  /**
   * Starts classifying the analyzed resume version against one page of its profile's imported
   * jobs (after `afterJobId`), then sends the next page to itself;
   * `PairMatching.classifyMissing` skips complete pairs.
   */
  classifyResumeVersion: Restate.handler({
    input: Schema.Struct({
      resumeVersionId: resumeVersionIdSchema,
      afterJobId: Schema.NullOr(jobIdSchema),
    }),
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
  /**
   * Starts classifying the profile's analyzed resume versions against the jobs, skipping jobs its
   * matching excludes. Sent through ingress by `Pipeline.classifyJobs` when jobs come back.
   * `PairMatching.classifyMissing` skips complete pairs.
   */
  classifyJobs: Restate.handler({
    input: Schema.Struct({ profileId: profileIdSchema, jobIds: Schema.Array(jobIdSchema) }),
    success: Schema.Void,
  }),
});

/** One page of an import at one attempt; its visit is sent with this as its idempotency key. */
export const pageVisitSchema = Schema.Struct({
  importId: importIdSchema,
  pageKey: importPageKeySchema,
  attempt: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

/** One page of an import at one attempt. */
export type PageVisit = typeof pageVisitSchema.Type;

/** An import page at one attempt, within its import. */
export const pageAttemptSchema = pageVisitSchema.mapFields(Struct.pick(["pageKey", "attempt"]));

/** A page to add to an import: its key, URL and kind. */
export const newImportPageSchema = Schema.Struct({
  key: importPageKeySchema,
  url: importUrlSchema,
  kind: pageKindSchema,
});

/** A queued page a visit is for: its URL and kind, and its import's owner. */
export const queuedPageSchema = Schema.Struct({
  url: importUrlSchema,
  kind: pageKindSchema,
  profileId: profileIdSchema,
});

/**
 * Imports, stored in Postgres: each step returns state read after its write, so a re-run step
 * sends the same visits. `start` and `retry` are called through ingress by `Pipeline`, after
 * ownership checks.
 */
export const Imports = Restate.service("Imports", {
  /**
   * Creates the import with its seeds (already identified) for the user's profile, unless it
   * exists, then sends a visit for each seed still queued. Called with the idempotency key
   * `<userId>:<importId>`. An import of another profile is left alone.
   */
  start: Restate.handler({
    input: Schema.Struct({
      userId: userIdSchema,
      importId: importIdSchema,
      seeds: Schema.Array(newImportPageSchema),
    }),
    success: Schema.Void,
  }),
  /**
   * Creates the import of submitted postings, each a seed keyed by its job ID, for the user's
   * profile unless it exists, then sends `importPosting` for each seed still queued. Called with
   * the idempotency key `<userId>:<importId>`. An import of another profile is left alone.
   */
  startPostings: Restate.handler({
    input: Schema.Struct({
      userId: userIdSchema,
      importId: importIdSchema,
      postings: Schema.Array(Schema.Struct({ key: jobIdSchema, posting: submittedPostingSchema })),
    }),
    success: Schema.Void,
  }),
  /**
   * Stores one submitted posting while its page is queued at the attempt, then imports its job as
   * `visitPage` imports a job page's; settles the page done, or failed with a safe message.
   * Retrying the import never queues it again. Cancelling it fails a still-queued page "Import
   * stopped".
   */
  importPosting: Restate.handler({
    input: Schema.Struct({ ...pageVisitSchema.fields, posting: submittedPostingSchema }),
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
  /** Queues the import's failed pages again at their next attempt and sends a visit for each. */
  retry: Restate.handler({ input: importIdSchema, success: Schema.Void }),
  /**
   * Visits one page while it is queued at the attempt: a job page imports its job; an index page
   * adds its links as pages and sends a visit for each. Settles the page done, or failed with a
   * safe message. A defect retries, then pauses the visit with its page still queued, so a resumed
   * visit completes the work its committed settle owes; cancelling it fails a still-queued page
   * "Import stopped".
   */
  visitPage: Restate.handler({
    input: pageVisitSchema,
    success: Schema.Void,
    options: { ingressPrivate: true },
  }),
});
