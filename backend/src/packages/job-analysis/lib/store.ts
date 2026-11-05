/** Persistence of the `analysis.jobs` table: the store service, its interface and layer. */
export * as JobAnalysisStore from "./store";

import { asc, eq, gt, inArray, type SQL, sql } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";

import type { JobClassifierId, JobClassifierResults } from "#packages/classify/schema";
import { Database } from "#packages/db/service";
import type { JobId, StructuredJob } from "#packages/structured-job/schema";

import { type JobAnalysisChanged, jobAnalysisChangedSchema } from "../schema";
import { jobs } from "./tables";

/** Reads and writes of `analysis.jobs`, owned by job-analysis. Database failures are defects. */
export interface Interface {
  /** The job's stored analysis; undefined while nothing is stored for it. */
  readonly getJobAnalysis: (jobId: JobId) => Effect.Effect<JobAnalysisChanged | undefined>;
  /**
   * Stores the structured job unless one is stored: the stored one wins. Bumps the revision.
   */
  readonly saveStructuredJob: (jobId: JobId, structured: StructuredJob) => Effect.Effect<void>;
  /**
   * Stores one job classifier result unless one is stored: the stored one wins. Bumps the revision.
   */
  readonly saveJobClassifierResult: <K extends JobClassifierId>(
    jobId: JobId,
    classifier: K,
    result: NonNullable<JobClassifierResults[K]>,
  ) => Effect.Effect<void>;
  /** The stored analyses of any of the jobs; jobs without one are left out. */
  readonly findJobAnalyses: (
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<JobAnalysisChanged>>;
  /** Up to `limit` stored analyses, by job ID, after `afterJobId` when given (keyset). */
  readonly listJobAnalyses: (
    afterJobId: JobId | null,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<JobAnalysisChanged>>;
}

/** Persistence of `analysis.jobs`; computation and durable orchestration stay with callers. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-analysis/JobAnalysisStore",
) {}

/** The store backed by the database. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;

    /** Inserts the job's analysis, or applies `set` to the stored one, bumping its revision. */
    const upsert = Effect.fnUntraced(function* (
      jobId: JobId,
      values: Pick<typeof jobs.$inferInsert, "structured" | "classifierResults">,
      set: { structured: SQL } | { classifierResults: SQL },
    ) {
      yield* db
        .insert(jobs)
        .values({ jobId, ...values })
        .onConflictDoUpdate({ target: jobs.jobId, set: { ...set, revision: nextRevision } });
    });

    return Service.of({
      getJobAnalysis: Effect.fn("getJobAnalysis")(function* (jobId) {
        const [row] = yield* db.select(analysisColumns).from(jobs).where(eq(jobs.jobId, jobId));
        return row && (yield* decodeAnalysis(row));
      }, Effect.orDie),
      saveStructuredJob: Effect.fn("saveStructuredJob")(
        (jobId, structured) =>
          upsert(
            jobId,
            { structured },
            { structured: sql`coalesce(${jobs.structured}, excluded.structured)` },
          ),
        Effect.orDie,
      ),
      saveJobClassifierResult: Effect.fn("saveJobClassifierResult")(
        (jobId, classifier, result) =>
          upsert(
            jobId,
            { classifierResults: { [classifier]: result } },
            // jsonb `||` keeps the right operand's keys: a stored result wins.
            {
              classifierResults: sql`excluded.classifier_results || ${jobs.classifierResults}`,
            },
          ),
        Effect.orDie,
      ),
      findJobAnalyses: Effect.fn("findJobAnalyses")(function* (jobIds) {
        if (jobIds.length === 0) return [];
        const rows = yield* db
          .select(analysisColumns)
          .from(jobs)
          .where(inArray(jobs.jobId, [...jobIds]));
        return yield* Effect.forEach(rows, decodeAnalysis);
      }, Effect.orDie),
      listJobAnalyses: Effect.fn("listJobAnalyses")(function* (afterJobId, limit) {
        const rows = yield* db
          .select(analysisColumns)
          .from(jobs)
          .where(afterJobId === null ? undefined : gt(jobs.jobId, afterJobId))
          .orderBy(asc(jobs.jobId))
          .limit(limit);
        return yield* Effect.forEach(rows, decodeAnalysis);
      }, Effect.orDie),
    });
  }),
);

/** Every write increments the revision in its own statement, so revisions order a job's writes. */
const nextRevision = sql`${jobs.revision} + 1`;

const analysisColumns = {
  jobId: jobs.jobId,
  revision: jobs.revision,
  structured: jobs.structured,
  classifiers: jobs.classifierResults,
};

// Stored data is decoded with its owners' schemas; bad stored data is a defect.
const decodeAnalysis = (row: unknown) =>
  Schema.decodeUnknownEffect(jobAnalysisChangedSchema)(row).pipe(Effect.orDie);
