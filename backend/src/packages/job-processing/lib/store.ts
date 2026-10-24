import { DrizzleQueryError, and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { Effect } from "effect";
import postgres from "postgres";
import { z } from "zod";

import { yearMonthSchema } from "#lib/dates";
import { classifierResultsSchema } from "#packages/classify/schema";
import { db } from "#packages/db";
import { jobs, profiles, resumeBuckets, resumeJobs, resumes } from "#packages/db/schema";
import type { FetchedJob } from "#packages/job-sources";
import { criterionAssessmentSchema } from "#packages/matching-core/schema";
import { type StructuredJob, structuredJobSchema } from "#packages/structured-job/schema";
import { type StructuredResume, structuredResumeSchema } from "#packages/structured-resume/schema";

import type { JobSummary } from "../schema";
import { type JobStoreError, JobStoreFailed, JobStoreUnavailable } from "./errors";

/** Jobs returned by {@link listLatestJobs}. */
const latestJobsLimit = 100;

/** Classifies known database failures before they leave the persistence boundary. */
function jobStoreFailure(operation: string, code: string, cause: unknown): JobStoreError {
  const transient =
    (/^(08|40|53)/.test(code) && code !== "08P01") ||
    [
      "55P03",
      "57014",
      "57P01",
      "57P02",
      "57P03",
      "ECONNREFUSED",
      "ECONNRESET",
      "EPIPE",
      "ETIMEDOUT",
      "EAI_AGAIN",
      "CONNECTION_CLOSED",
      "CONNECTION_ENDED",
      "CONNECTION_DESTROYED",
      "CONNECT_TIMEOUT",
      "SOCKET_CLOSED",
    ].includes(code);
  return transient
    ? new JobStoreUnavailable({ operation, code, cause })
    : new JobStoreFailed({ operation, code, cause });
}

/** Runs only the database call; parsing and application invariants stay outside this boundary. */
function jobStoreQuery<A>(operation: string, query: () => PromiseLike<A>) {
  return Effect.tryPromise({ try: async () => await query(), catch: (cause) => cause }).pipe(
    Effect.catch((failure) => {
      // Drizzle's wrapper includes SQL and parameters; retain only the underlying failure.
      const cause = failure instanceof DrizzleQueryError ? failure.cause : failure;
      if (cause instanceof postgres.PostgresError) {
        // Invalid SQL, invalid values and broken integrity constraints are programming defects.
        if (/^(22|23|42|0A|XX)/.test(cause.code) && cause.code !== "42501") {
          return Effect.die(cause);
        }
        return Effect.fail(jobStoreFailure(operation, cause.code, cause));
      }
      if (cause instanceof Error && "code" in cause && typeof cause.code === "string") {
        if (
          [
            "ECONNREFUSED",
            "ECONNRESET",
            "EPIPE",
            "ETIMEDOUT",
            "ENOTFOUND",
            "EAI_AGAIN",
            "CONNECTION_CLOSED",
            "CONNECTION_ENDED",
            "CONNECTION_DESTROYED",
            "CONNECT_TIMEOUT",
            "SOCKET_CLOSED",
          ].includes(cause.code)
        ) {
          return Effect.fail(jobStoreFailure(operation, cause.code, cause));
        }
      }
      return Effect.die(cause);
    }),
  );
}

/** The latest {@link latestJobsLimit} stored jobs, newest posting first. */
export const listLatestJobs = Effect.fn("JobProcessing.listLatestJobs")(
  function* (): Effect.fn.Return<JobSummary[], JobStoreError> {
    const rows = yield* jobStoreQuery("listLatestJobs", () =>
      db
        .select({
          id: jobs.id,
          title: jobs.title,
          company: jobs.company,
          datePosted: jobs.datePosted,
        })
        .from(jobs)
        .orderBy(desc(jobs.datePosted), jobs.id)
        .limit(latestJobsLimit),
    );
    return rows.map((row) => ({ ...row, datePosted: row.datePosted.toISOString() }));
  },
);

/** Snapshot of the user's ready, non-deleted resumes, oldest first; processing resumes are skipped. */
export const listReadyResumeIds = Effect.fn("JobProcessing.listReadyResumeIds")(function* (
  userId: string,
): Effect.fn.Return<string[], JobStoreError> {
  const rows = yield* jobStoreQuery("listReadyResumeIds", () =>
    db
      .select({ id: resumes.id })
      .from(resumes)
      .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
      .innerJoin(profiles, eq(profiles.id, resumeBuckets.profileId))
      .where(
        and(
          eq(profiles.userId, userId),
          eq(resumes.status, "ready"),
          isNull(resumes.deletedAt),
          isNull(resumeBuckets.deletedAt),
        ),
      )
      .orderBy(asc(resumes.createdAt), asc(resumes.id)),
  );
  return rows.map(({ id }) => id);
});

/**
 * Inserts a fetched job. A job already stored keeps its description and what was computed from
 * it, so existing matches stay consistent; only its fetch time and online state are refreshed.
 */
export const saveFetchedJob = Effect.fn("JobProcessing.saveFetchedJob")(function* ({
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

/** Whether the job is stored; absence is ordinary: the job has not been fetched yet. */
export const isJobStored = Effect.fn("JobProcessing.isJobStored")(function* (
  jobId: string,
): Effect.fn.Return<boolean, JobStoreError> {
  const rows = yield* jobStoreQuery("isJobStored", () =>
    db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, jobId)),
  );
  return rows.length > 0;
});

/** Whether the job is stored with its structured job: prepared for matching. */
export const isJobStructured = Effect.fn("JobProcessing.isJobStructured")(function* (
  jobId: string,
): Effect.fn.Return<boolean, JobStoreError> {
  const rows = yield* jobStoreQuery("isJobStructured", () =>
    db
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.id, jobId), isNotNull(jobs.structured))),
  );
  return rows.length > 0;
});

/** Job classifier results stored on a job; each is its own result and absent until computed. */
const jobClassifierResultsSchema = classifierResultsSchema.pick({
  "job-professionalism": true,
  "job-professionalism-extended": true,
});
type JobClassifierResults = z.infer<typeof jobClassifierResultsSchema>;

/** Classifiers whose results are stored on a job: they read only its Job Markdown. */
export type JobClassifierId = keyof JobClassifierResults;

/** Every job classifier; all are required for a prepared job. */
export const jobClassifierIds = jobClassifierResultsSchema.keyof().options;

/** A job's preparation results so far; each is complete or absent. */
const jobPreparationSchema = z.object({
  structured: structuredJobSchema.nullable(),
  classifierResults: jobClassifierResultsSchema,
});
type JobPreparation = z.infer<typeof jobPreparationSchema>;

/** A stored job's Job Markdown and its preparation results so far; throws when the job is absent. */
export const findJobPreparation = Effect.fn("JobProcessing.findJobPreparation")(function* (
  jobId: string,
): Effect.fn.Return<JobPreparation & { markdown: string }, JobStoreError> {
  const [row] = yield* jobStoreQuery("findJobPreparation", () =>
    db
      .select({
        markdown: jobs.markdown,
        structured: jobs.structured,
        classifierResults: jobs.classifierResults,
      })
      .from(jobs)
      .where(eq(jobs.id, jobId)),
  );
  if (!row) throw new Error(`Job ${jobId} is not stored`);
  const preparation = jobPreparationSchema.parse({
    structured: row.structured,
    classifierResults: row.classifierResults ?? {},
  });
  return { markdown: row.markdown, ...preparation };
});

/**
 * Stores preparation results that are still absent, atomically: a stored structured job and
 * stored classifier results win over these, so concurrent losers must read the stored winners.
 */
export const saveJobPreparation = Effect.fn("JobProcessing.saveJobPreparation")(function* (
  jobId: string,
  {
    structured,
    classifierResults,
  }: { structured?: StructuredJob } & Pick<JobPreparation, "classifierResults">,
): Effect.fn.Return<void, JobStoreError> {
  yield* jobStoreQuery("saveJobPreparation", () =>
    db
      .update(jobs)
      .set({
        ...(structured && {
          structured: sql`coalesce(${jobs.structured}, ${JSON.stringify(structured)}::jsonb)`,
        }),
        classifierResults: sql`${JSON.stringify(classifierResults)}::jsonb || coalesce(${jobs.classifierResults}, '{}'::jsonb)`,
      })
      .where(eq(jobs.id, jobId)),
  );
});

/** A ready resume's content; undefined unless ready and not deleted. */
export const findReadyResume = Effect.fn("JobProcessing.findReadyResume")(function* (
  resumeId: string,
): Effect.fn.Return<{ markdown: string; structured: StructuredResume } | undefined, JobStoreError> {
  const [row] = yield* jobStoreQuery("findReadyResume", () =>
    db
      .select({ markdown: resumes.markdown, structured: resumes.structured })
      .from(resumes)
      .innerJoin(resumeBuckets, eq(resumeBuckets.id, resumes.bucketId))
      .where(
        and(
          eq(resumes.id, resumeId),
          eq(resumes.status, "ready"),
          isNull(resumes.deletedAt),
          isNull(resumeBuckets.deletedAt),
        ),
      ),
  );
  if (!row?.markdown || !row.structured) return undefined;
  return { markdown: row.markdown, structured: structuredResumeSchema.parse(row.structured) };
});

/** A match: criterion assessments with the month they are as of; stored whole or absent. */
const matchSchema = z.object({
  asOf: yearMonthSchema,
  criterionAssessments: criterionAssessmentSchema.array(),
});
type Match = z.infer<typeof matchSchema>;

/** Match classifier results; each is its own result and absent until computed. */
const matchClassifierResultsSchema = classifierResultsSchema.pick({
  "cv-relevance": true,
  "seniority-fit": true,
});
type MatchClassifierResults = z.infer<typeof matchClassifierResultsSchema>;

/** Classifiers whose results are stored on a resume's job list entry: they read both Markdowns. */
export type MatchClassifierId = keyof MatchClassifierResults;

/** Every match classifier. */
export const matchClassifierIds = matchClassifierResultsSchema.keyof().options;

/** A resume's computed results for one job: its match and match classifier results. */
interface ResumeJobResults {
  match?: Match;
  classifierResults: MatchClassifierResults;
}

/** The resume's stored results for the job; undefined when the job is not in its job list. */
export const findResumeJobResults = Effect.fn("JobProcessing.findResumeJobResults")(function* (
  resumeId: string,
  jobId: string,
): Effect.fn.Return<ResumeJobResults | undefined, JobStoreError> {
  const [row] = yield* jobStoreQuery("findResumeJobResults", () =>
    db
      .select({
        asOf: resumeJobs.matchedAsOf,
        criterionAssessments: resumeJobs.criterionAssessments,
        classifierResults: resumeJobs.classifierResults,
      })
      .from(resumeJobs)
      .where(and(eq(resumeJobs.resumeId, resumeId), eq(resumeJobs.jobId, jobId))),
  );
  if (!row) return undefined;
  const { asOf, criterionAssessments, classifierResults } = row;
  return {
    ...(criterionAssessments !== null && {
      match: matchSchema.parse({ asOf, criterionAssessments }),
    }),
    classifierResults: matchClassifierResultsSchema.parse(classifierResults ?? {}),
  };
});

/**
 * Adds the job to the resume's job list and stores results atomically; triage and labels are never
 * touched. Stores the match only if none is stored, so the first stored match wins, and makes the
 * entry ready; adds missing classifier results, keeping stored ones. Without a match the match
 * status is kept, or processing for a new entry.
 */
export const saveResumeJobResults = Effect.fn("JobProcessing.saveResumeJobResults")(function* (
  resumeId: string,
  jobId: string,
  { match, classifierResults }: ResumeJobResults,
): Effect.fn.Return<void, JobStoreError> {
  const storeMatch = sql`${resumeJobs.criterionAssessments} is null and excluded.criterion_assessments is not null`;
  yield* jobStoreQuery("saveResumeJobResults", () =>
    db
      .insert(resumeJobs)
      .values({
        resumeId,
        jobId,
        matchStatus: match ? "ready" : "processing",
        matchedAsOf: match?.asOf ?? null,
        criterionAssessments: match?.criterionAssessments ?? null,
        classifierResults,
      })
      .onConflictDoUpdate({
        target: [resumeJobs.resumeId, resumeJobs.jobId],
        set: {
          matchStatus: sql`case when ${storeMatch} then excluded.match_status else ${resumeJobs.matchStatus} end`,
          matchedAsOf: sql`case when ${storeMatch} then excluded.matched_as_of else ${resumeJobs.matchedAsOf} end`,
          criterionAssessments: sql`case when ${storeMatch} then excluded.criterion_assessments else ${resumeJobs.criterionAssessments} end`,
          classifierResults: sql`coalesce(excluded.classifier_results, '{}'::jsonb) || coalesce(${resumeJobs.classifierResults}, '{}'::jsonb)`,
        },
      }),
  );
});

/**
 * Adds the job to the resume's job list as processing, before its match is computed: a new entry,
 * or a failed one being retried. A stored match stays ready.
 */
export const startMatch = Effect.fn("JobProcessing.startMatch")(function* (
  resumeId: string,
  jobId: string,
): Effect.fn.Return<void, JobStoreError> {
  yield* setMatchStatusUnlessMatched("startMatch", resumeId, jobId, "processing");
});

/**
 * Marks the resume's match for the job failed after matching ended without storing one; adds the
 * job to the resume's job list if absent. A stored match stays ready.
 */
export const markMatchFailed = Effect.fn("JobProcessing.markMatchFailed")(function* (
  resumeId: string,
  jobId: string,
): Effect.fn.Return<void, JobStoreError> {
  yield* setMatchStatusUnlessMatched("markMatchFailed", resumeId, jobId, "failed");
});

function setMatchStatusUnlessMatched(
  operation: string,
  resumeId: string,
  jobId: string,
  matchStatus: "processing" | "failed",
) {
  return jobStoreQuery(operation, () =>
    db
      .insert(resumeJobs)
      .values({ resumeId, jobId, matchStatus })
      .onConflictDoUpdate({
        target: [resumeJobs.resumeId, resumeJobs.jobId],
        set: { matchStatus },
        setWhere: sql`${resumeJobs.criterionAssessments} is null`,
      }),
  );
}
