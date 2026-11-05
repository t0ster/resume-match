/** Persistence of the `jobs` table: the store service, its interface and layer. */
export * as PostingsStore from "./store";

import { asc, desc, eq, gt, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import { Database } from "#packages/db/service";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";

import { type StoredPosting, storedPostingSchema } from "../schema";
import type { FetchedJob } from "./sources/schema";
import { jobs } from "./tables";

/** Reads and writes of the `jobs` table, owned by postings. */
export interface Interface {
  /** The stored posting with its Job Markdown; undefined when absent. */
  readonly findJob: (jobId: JobId) => Effect.Effect<StoredPosting | undefined>;
  /** The 100 latest stored postings, newest posting first. */
  readonly listLatestJobs: () => Effect.Effect<ReadonlyArray<StoredPosting>>;
  /** Up to `limit` stored job IDs, ascending, after `afterJobId` when given (keyset). */
  readonly listJobIds: (
    afterJobId: JobId | null,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<JobId>>;
  /**
   * Inserts a fetched job. A job already stored keeps its description and what was computed from
   * it, so existing analyses and matches stay consistent; only its fetch time and online state are refreshed.
   */
  readonly saveFetchedJob: (job: FetchedJob) => Effect.Effect<void>;
}

/** Persistence of the `jobs` table, owned by postings; fetching, computation and durable orchestration stay with callers. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/postings/PostingsStore",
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
        const [row] = yield* db.select(storedPostingColumns).from(jobs).where(eq(jobs.id, jobId));
        if (!row) return undefined;
        return yield* decodeStoredPosting(row);
      }, Effect.orDie),
      listLatestJobs: Effect.fn("listLatestJobs")(function* () {
        const rows = yield* db
          .select(storedPostingColumns)
          .from(jobs)
          .orderBy(desc(jobs.datePosted), jobs.id)
          .limit(latestJobsLimit);
        return yield* Effect.forEach(rows, decodeStoredPosting);
      }, Effect.orDie),
      listJobIds: Effect.fn("listJobIds")(function* (afterJobId, limit) {
        const rows = yield* db
          .select({ id: jobs.id })
          .from(jobs)
          .where(afterJobId === null ? undefined : gt(jobs.id, afterJobId))
          .orderBy(asc(jobs.id))
          .limit(limit);
        return yield* Effect.forEach(rows, (row) => decodeJobId(row.id));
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
    });
  }),
);

/** Every write increments the revision in its own statement, so revisions order a job's writes. */
const nextRevision = sql`${jobs.revision} + 1`;

/** The columns of a {@link StoredPosting}. */
const storedPostingColumns = {
  id: jobs.id,
  revision: jobs.revision,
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
};

const decodeStoredPosting = ({
  id,
  revision,
  datePosted,
  lastFetchedAt,
  ...posting
}: {
  id: string;
  revision: number;
  datePosted: Date;
  lastFetchedAt: Date;
  [column: string]: unknown;
}) =>
  Schema.decodeUnknownEffect(storedPostingSchema)({
    jobId: id,
    revision,
    posting: {
      ...posting,
      datePosted: datePosted.toISOString(),
      lastFetchedAt: lastFetchedAt.toISOString(),
    },
  }).pipe(Effect.orDie);

// Stored data is decoded with its owners' schemas; bad stored data is a defect.
const decodeJobId = (id: string) => Schema.decodeUnknownEffect(jobIdSchema)(id).pipe(Effect.orDie);
