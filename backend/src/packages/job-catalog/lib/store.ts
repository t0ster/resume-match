/** Persistence of the `jobs` table: the store service, its interface and layer. */
export * as JobCatalogStore from "./store";

import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import type { JobClassifierResults } from "#packages/classify/schema";
import { jobs } from "#packages/db/schema";
import { Database } from "#packages/db/service";
import type { FetchedJob } from "#packages/job-sources/schema";
import {
  type Job,
  type JobId,
  jobIdSchema,
  type StructuredJob,
  structuredJobSchema,
} from "#packages/structured-job/schema";

import type { JobSummary } from "../schema";

/** A job's preparation results so far; each is complete or absent. */
export type JobPreparation = {
  structured: StructuredJob | null;
  classifierResults: JobClassifierResults;
};

/** A stored job without its Job Markdown, with its job classifier results so far. */
export type CatalogJob = Omit<Job, "markdown"> & { classifierResults: JobClassifierResults };

/** Reads and writes of the `jobs` table, owned by job-catalog. */
export interface Interface {
  /** The stored jobs among `jobIds`, in no particular order; absent IDs are skipped. */
  readonly getJobs: (jobIds: ReadonlyArray<JobId>) => Effect.Effect<ReadonlyArray<CatalogJob>>;
  /** The 100 latest stored jobs, newest posting first. */
  readonly listLatestJobs: () => Effect.Effect<ReadonlyArray<JobSummary>>;
  /** Whether the job is stored; absence is ordinary: the job has not been fetched yet. */
  readonly isJobStored: (jobId: JobId) => Effect.Effect<boolean>;
  /**
   * Inserts a fetched job. A job already stored keeps its description and what was computed from
   * it, so existing matches stay consistent; only its fetch time and online state are refreshed.
   */
  readonly saveFetchedJob: (job: FetchedJob) => Effect.Effect<void>;
  /** A stored job's Job Markdown and its preparation results so far; throws when the job is absent. */
  readonly findJobPreparation: (
    jobId: JobId,
  ) => Effect.Effect<JobPreparation & { markdown: string }>;
  /** Whether the job is stored with its structured job: prepared for matching. */
  readonly isJobStructured: (jobId: JobId) => Effect.Effect<boolean>;
  /**
   * Stores preparation results that are still absent, atomically: a stored structured job and
   * stored classifier results win over these, so concurrent losers must read the stored winners.
   */
  readonly saveJobPreparation: (
    jobId: JobId,
    preparation: { structured?: StructuredJob } & Pick<JobPreparation, "classifierResults">,
  ) => Effect.Effect<void>;
}

/** Persistence of the `jobs` table, owned by job-catalog; fetching, computation and durable orchestration stay with callers. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-catalog/JobCatalogStore",
) {}

/** The store backed by the database. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;
    /** Jobs returned by {@link listLatestJobs}. */
    const latestJobsLimit = 100;

    return Service.of({
      getJobs: Effect.fn("getJobs")(function* (jobIds) {
        if (jobIds.length === 0) return [];
        const rows = yield* db
          .select({
            id: jobs.id,
            title: jobs.title,
            company: jobs.company,
            url: jobs.url,
            datePosted: jobs.datePosted,
            lastFetchedAt: jobs.lastFetchedAt,
            offline: jobs.offline,
            salary: jobs.salary,
            employmentType: jobs.employmentType,
            locationTypes: jobs.locationTypes,
            candidateCountries: jobs.candidateCountries,
            structured: jobs.structured,
            classifierResults: jobs.classifierResults,
          })
          .from(jobs)
          .where(inArray(jobs.id, [...new Set(jobIds)]));
        return yield* Effect.forEach(rows, (row) =>
          Effect.gen(function* () {
            return {
              ...row,
              id: yield* decodeJobId(row.id),
              url: new URL(row.url),
              datePosted: DateTime.fromDateUnsafe(row.datePosted),
              lastFetchedAt: DateTime.fromDateUnsafe(row.lastFetchedAt),
              structured: row.structured && (yield* decodeStructuredJob(row.structured)),
              classifierResults: row.classifierResults ?? {},
            };
          }),
        );
      }, Effect.orDie),
      listLatestJobs: Effect.fn("listLatestJobs")(function* () {
        const rows = yield* db
          .select({
            id: jobs.id,
            title: jobs.title,
            company: jobs.company,
            datePosted: jobs.datePosted,
          })
          .from(jobs)
          .orderBy(desc(jobs.datePosted), jobs.id)
          .limit(latestJobsLimit);
        return yield* Effect.forEach(rows, (row) =>
          Effect.map(decodeJobId(row.id), (id) => ({
            ...row,
            id,
            datePosted: DateTime.fromDateUnsafe(row.datePosted),
          })),
        );
      }, Effect.orDie),
      isJobStored: Effect.fn("isJobStored")(function* (jobId) {
        const rows = yield* db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, jobId));
        return rows.length > 0;
      }, Effect.orDie),
      saveFetchedJob: Effect.fn("saveFetchedJob")(function* ({ job, sourceMetadata }) {
        const fetchState = {
          lastFetchedAt: DateTime.toDateUtc(job.lastFetchedAt),
          offline: job.offline,
        };
        yield* db
          .insert(jobs)
          .values({
            id: job.id,
            title: job.title,
            company: job.company,
            url: job.url.href,
            datePosted: DateTime.toDateUtc(job.datePosted),
            markdown: job.markdown,
            salary: job.salary,
            employmentType: job.employmentType,
            locationTypes: [...job.locationTypes],
            candidateCountries: [...job.candidateCountries],
            meta: sourceMetadata,
            ...fetchState,
          })
          .onConflictDoUpdate({ target: jobs.id, set: fetchState });
      }, Effect.orDie),
      findJobPreparation: Effect.fn("findJobPreparation")(function* (jobId) {
        const [row] = yield* db
          .select({
            markdown: jobs.markdown,
            structured: jobs.structured,
            classifierResults: jobs.classifierResults,
          })
          .from(jobs)
          .where(eq(jobs.id, jobId));
        if (!row) return yield* Effect.die(new Error(`Job ${jobId} is not stored`));
        return {
          ...row,
          structured: row.structured && (yield* decodeStructuredJob(row.structured)),
          classifierResults: row.classifierResults ?? {},
        };
      }, Effect.orDie),
      isJobStructured: Effect.fn("isJobStructured")(function* (jobId) {
        const rows = yield* db
          .select({ id: jobs.id })
          .from(jobs)
          .where(and(eq(jobs.id, jobId), isNotNull(jobs.structured)));
        return rows.length > 0;
      }, Effect.orDie),
      saveJobPreparation: Effect.fn("saveJobPreparation")(function* (
        jobId,
        { structured, classifierResults },
      ) {
        yield* db
          .update(jobs)
          .set({
            ...(structured && {
              structured: sql`coalesce(${jobs.structured}, ${JSON.stringify(structured)}::jsonb)`,
            }),
            classifierResults: sql`${JSON.stringify(classifierResults)}::jsonb || coalesce(${jobs.classifierResults}, '{}'::jsonb)`,
          })
          .where(eq(jobs.id, jobId));
      }, Effect.orDie),
    });
  }),
);

// Stored data is decoded with its owners' schemas; bad stored data is a defect. JSON columns
// holding IDs are decoded whole (#16).
const decodeJobId = (id: string) => Schema.decodeUnknownEffect(jobIdSchema)(id).pipe(Effect.orDie);
const decodeStructuredJob = (value: unknown) =>
  Schema.decodeUnknownEffect(structuredJobSchema)(value).pipe(Effect.orDie);
