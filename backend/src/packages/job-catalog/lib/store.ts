/** Persistence of the `jobs` table: the store service, its interface and layer. */
export * as JobCatalogStore from "./store";

import { and, asc, desc, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import type { JobClassifierResults } from "#packages/classify/schema";
import { Database } from "#packages/db/service";
import type { FetchedJob } from "#packages/job-sources/schema";
import {
  type Job,
  type JobId,
  jobIdSchema,
  type StructuredJob,
  structuredJobSchema,
} from "#packages/structured-job/schema";

import { type JobChanged, jobChangedSchema, type JobSummary } from "../schema";
import { jobs } from "./tables";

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
   * Returns the persisted job's change.
   */
  readonly saveFetchedJob: (job: FetchedJob) => Effect.Effect<JobChanged>;
  /** The stored job's current list facts and revision; dies when the job is absent. */
  readonly findJobChange: (jobId: JobId) => Effect.Effect<JobChanged>;
  /** Up to `limit` stored jobs' changes, by job ID, after `afterJobId` when given (keyset). */
  readonly listJobChanges: (
    afterJobId: JobId | null,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<JobChanged>>;
  /** A stored job's Job Markdown and its preparation results so far; throws when the job is absent. */
  readonly findJobPreparation: (
    jobId: JobId,
  ) => Effect.Effect<JobPreparation & { markdown: string }>;
  /** Whether the job is stored with its structured job: prepared for matching. */
  readonly isJobStructured: (jobId: JobId) => Effect.Effect<boolean>;
  /**
   * Stores preparation results that are still absent, atomically: a stored structured job and
   * stored classifier results win over these, so concurrent losers must read the stored winners.
   * Returns the persisted job's change; dies when the job is absent.
   */
  readonly saveJobPreparation: (
    jobId: JobId,
    preparation: { structured?: StructuredJob } & Pick<JobPreparation, "classifierResults">,
  ) => Effect.Effect<JobChanged>;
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
        const [row] = yield* db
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
          .onConflictDoUpdate({ target: jobs.id, set: { ...fetchState, revision: nextRevision } })
          .returning(jobChangeColumns);
        if (!row) return yield* Effect.die(new Error(`Job ${job.id} upsert returned no row`));
        return yield* decodeJobChange(row);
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
        const [row] = yield* db
          .update(jobs)
          .set({
            revision: nextRevision,
            ...(structured && {
              structured: sql`coalesce(${jobs.structured}, ${JSON.stringify(structured)}::jsonb)`,
            }),
            classifierResults: sql`${JSON.stringify(classifierResults)}::jsonb || coalesce(${jobs.classifierResults}, '{}'::jsonb)`,
          })
          .where(eq(jobs.id, jobId))
          .returning(jobChangeColumns);
        if (!row) return yield* Effect.die(new Error(`Job ${jobId} is not stored`));
        return yield* decodeJobChange(row);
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
  prepared: sql<boolean>`${jobs.structured} is not null`,
  classifierResults: jobs.classifierResults,
};

const decodeJobChange = ({
  id,
  revision,
  datePosted,
  lastFetchedAt,
  classifierResults,
  ...job
}: {
  id: string;
  revision: number;
  datePosted: Date;
  lastFetchedAt: Date;
  classifierResults: unknown;
  [column: string]: unknown;
}) =>
  Schema.decodeUnknownEffect(jobChangedSchema)({
    jobId: id,
    revision,
    job: {
      ...job,
      datePosted: datePosted.toISOString(),
      lastFetchedAt: lastFetchedAt.toISOString(),
      classifierResults: classifierResults ?? {},
    },
  }).pipe(Effect.orDie);

// Stored data is decoded with its owners' schemas; bad stored data is a defect. JSON columns
// holding IDs are decoded whole (#16).
const decodeJobId = (id: string) => Schema.decodeUnknownEffect(jobIdSchema)(id).pipe(Effect.orDie);
const decodeStructuredJob = (value: unknown) =>
  Schema.decodeUnknownEffect(structuredJobSchema)(value).pipe(Effect.orDie);
