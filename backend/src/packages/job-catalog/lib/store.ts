/** Persistence of the `jobs` table: the store service, its interface and layer. */
export * as JobCatalogStore from "./store";

import { asc, desc, eq, gt, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import { Database } from "#packages/db/service";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";

import {
  type CatalogJob,
  catalogJobSchema,
  type JobChanged,
  jobChangedSchema,
  type JobSummary,
} from "../schema";
import type { FetchedJob } from "./sources/schema";
import { jobs } from "./tables";

/** Reads and writes of the `jobs` table, owned by job-catalog. */
export interface Interface {
  /** The stored job posting with its Job Markdown; undefined when absent. */
  readonly findJob: (jobId: JobId) => Effect.Effect<CatalogJob | undefined>;
  /** The 100 latest stored jobs, newest posting first. */
  readonly listLatestJobs: () => Effect.Effect<ReadonlyArray<JobSummary>>;
  /** Whether the job is stored; absence is ordinary: the job has not been fetched yet. */
  readonly isJobStored: (jobId: JobId) => Effect.Effect<boolean>;
  /**
   * Inserts a fetched job. A job already stored keeps its description and what was computed from
   * it, so existing analyses and matches stay consistent; only its fetch time and online state are refreshed.
   */
  readonly saveFetchedJob: (job: FetchedJob) => Effect.Effect<void>;
  /** The stored job's current list facts and revision; dies when the job is absent. */
  readonly findJobChange: (jobId: JobId) => Effect.Effect<JobChanged>;
  /** Up to `limit` stored jobs' changes, by job ID, after `afterJobId` when given (keyset). */
  readonly listJobChanges: (
    afterJobId: JobId | null,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<JobChanged>>;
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
      findJob: Effect.fn("findJob")(function* (jobId) {
        const [row] = yield* db
          .select({
            id: jobs.id,
            title: jobs.title,
            company: jobs.company,
            url: jobs.url,
            datePosted: jobs.datePosted,
            lastFetchedAt: jobs.lastFetchedAt,
            offline: jobs.offline,
            markdown: jobs.markdown,
            salary: jobs.salary,
            employmentType: jobs.employmentType,
            locationTypes: jobs.locationTypes,
            candidateCountries: jobs.candidateCountries,
          })
          .from(jobs)
          .where(eq(jobs.id, jobId));
        if (!row) return undefined;
        return yield* Schema.decodeUnknownEffect(catalogJobSchema)({
          ...row,
          datePosted: row.datePosted.toISOString(),
          lastFetchedAt: row.lastFetchedAt.toISOString(),
        });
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
          .onConflictDoUpdate({ target: jobs.id, set: { ...fetchState, revision: nextRevision } });
      }, Effect.orDie),
      findJobChange: Effect.fn("findJobChange")(function* (jobId) {
        const [row] = yield* db.select(jobChangeColumns).from(jobs).where(eq(jobs.id, jobId));
        if (!row) return yield* Effect.die(new Error(`Job ${jobId} is not stored`));
        return yield* decodeJobChange(row);
      }, Effect.orDie),
      listJobChanges: Effect.fn("listJobChanges")(function* (afterJobId, limit) {
        const rows = yield* db
          .select(jobChangeColumns)
          .from(jobs)
          .where(afterJobId === null ? undefined : gt(jobs.id, afterJobId))
          .orderBy(asc(jobs.id))
          .limit(limit);
        return yield* Effect.forEach(rows, decodeJobChange);
      }, Effect.orDie),
    });
  }),
);

/** Every write increments the revision in its own statement, so revisions order a job's writes. */
const nextRevision = sql`${jobs.revision} + 1`;

/** The columns of a {@link JobChanged}. */
const jobChangeColumns = {
  id: jobs.id,
  revision: jobs.revision,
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
};

const decodeJobChange = ({
  id,
  revision,
  datePosted,
  lastFetchedAt,
  ...job
}: {
  id: string;
  revision: number;
  datePosted: Date;
  lastFetchedAt: Date;
  [column: string]: unknown;
}) =>
  Schema.decodeUnknownEffect(jobChangedSchema)({
    jobId: id,
    revision,
    job: {
      ...job,
      datePosted: datePosted.toISOString(),
      lastFetchedAt: lastFetchedAt.toISOString(),
    },
  }).pipe(Effect.orDie);

// Stored data is decoded with its owners' schemas; bad stored data is a defect. JSON columns
// holding IDs are decoded whole (#16).
const decodeJobId = (id: string) => Schema.decodeUnknownEffect(jobIdSchema)(id).pipe(Effect.orDie);
