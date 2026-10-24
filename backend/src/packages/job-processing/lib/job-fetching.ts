/**
 * A job found by URL: identified from the URL, and fetched and stored only when no job with that
 * ID is stored. Callers find a URL's job with {@link findOrFetchJob}, a `JobFetching` invocation
 * with its own retries.
 */
import type * as restate from "@restatedev/restate-sdk";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { z } from "zod";

import { type RestateCall, typedHandler, typedService } from "#lib/restate-effect";
import { db } from "#packages/db";
import { jobs } from "#packages/db/schema";
import { type FetchedJob, fetchJob, identifyJob } from "#packages/job-sources";

import { type FindJobError, type JobStoreError, findJobErrorSchema } from "./errors";
import { runImportStep } from "./import-step";
import { jobStoreQuery } from "./store";

/** The ID of the job at the URL; fetches and stores the job only when it is not stored. */
export function findOrFetchJob(
  ctx: restate.Context,
  url: string,
): RestateCall<string, FindJobError> {
  return jobFetching.client(ctx).findOrFetchJob(url);
}

/** Finds stored jobs by URL and fetches absent ones; called through this module only. */
export const jobFetching = typedService(
  "JobFetching",
  {
    /** The ID of the job at the URL; fetches and stores the job only when it is not stored. */
    findOrFetchJob: typedHandler(
      { input: z.url({ protocol: /^https?$/ }), failure: findJobErrorSchema },
      (ctx, url) =>
        runImportStep(ctx, "find-or-fetch-job", findOrFetchStoredJob(url), findJobErrorSchema)
          .effect,
    ),
  },
  { ingressPrivate: true },
);

/**
 * The ID of the job at `url`, fetching and storing it only when no job with that ID is stored.
 * A stored job is never fetched again: its Job Markdown stays the input of its results. One
 * durable step.
 */
const findOrFetchStoredJob = Effect.fn("JobFetching.findOrFetchStoredJob")(function* (
  url: string,
): Effect.fn.Return<string, FindJobError> {
  const pageUrl = new URL(url);
  const jobId = yield* identifyJob(pageUrl);
  if (yield* isJobStored(jobId)) return jobId;
  const fetched = yield* fetchJob(pageUrl);
  if (fetched.job.id !== jobId) {
    return yield* Effect.die(new Error(`Fetched job ${fetched.job.id} at ${url}, not ${jobId}`));
  }
  // A concurrently stored job wins; its Job Markdown is kept.
  yield* saveFetchedJob(fetched);
  return jobId;
});

/* Persistence of fetched jobs. */

/** Whether the job is stored; absence is ordinary: the job has not been fetched yet. */
const isJobStored = Effect.fn("JobFetching.isJobStored")(function* (
  jobId: string,
): Effect.fn.Return<boolean, JobStoreError> {
  const rows = yield* jobStoreQuery("isJobStored", () =>
    db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, jobId)),
  );
  return rows.length > 0;
});

/**
 * Inserts a fetched job. A job already stored keeps its description and what was computed from
 * it, so existing matches stay consistent; only its fetch time and online state are refreshed.
 */
const saveFetchedJob = Effect.fn("JobFetching.saveFetchedJob")(function* ({
  job,
  sourceMetadata,
}: FetchedJob): Effect.fn.Return<void, JobStoreError> {
  const fetchState = { lastFetchedAt: new Date(job.lastFetchedAt), offline: job.offline };
  yield* jobStoreQuery("saveFetchedJob", () =>
    db
      .insert(jobs)
      .values({
        id: job.id,
        title: job.title,
        company: job.company,
        url: job.url,
        datePosted: new Date(job.datePosted),
        markdown: job.markdown,
        salary: job.salary,
        employmentType: job.employmentType,
        locationTypes: job.locationTypes,
        candidateCountries: job.candidateCountries,
        meta: sourceMetadata,
        ...fetchState,
      })
      .onConflictDoUpdate({ target: jobs.id, set: fetchState }),
  );
});
