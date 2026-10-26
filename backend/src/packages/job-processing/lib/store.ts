import { DrizzleQueryError, and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { Effect } from "effect";
import postgres from "postgres";
import { z } from "zod";

import { yearMonthSchema } from "#lib/dates";
import { resumeJobClassifierResultsSchema } from "#packages/classify/schema";
import { db } from "#packages/db";
import {
  jobs,
  profiles,
  profileJobs,
  resumeVersionJobs,
  resumeVersions,
  resumes,
} from "#packages/db/schema";
import type { FetchedJob } from "#packages/job-sources";
import { criterionAssessmentSchema } from "#packages/matching-core/schema";
import type { StructuredJob } from "#packages/structured-job/schema";
import { type StructuredResume, structuredResumeSchema } from "#packages/structured-resume/schema";

import {
  type JobPreparation as StoredJobPreparation,
  jobPreparationSchema as storedJobPreparationSchema,
  type JobSummary,
  type MatchJobInput,
} from "../schema";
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

/** Joins a resume version to its resume when it is the resume's original version. */
const originalVersionOfResume = and(
  eq(resumes.id, resumeVersions.resumeId),
  isNull(resumeVersions.parentId),
);

/**
 * Snapshot of the versions of the user's ready, non-deleted resumes, oldest resume first;
 * processing resumes are skipped.
 */
export const listReadyResumeVersionIds = Effect.fn("JobProcessing.listReadyResumeVersionIds")(
  function* (userId: string): Effect.fn.Return<string[], JobStoreError> {
    const rows = yield* jobStoreQuery("listReadyResumeVersionIds", () =>
      db
        .select({ id: resumeVersions.id })
        .from(resumeVersions)
        .innerJoin(resumes, originalVersionOfResume)
        .innerJoin(profiles, eq(profiles.id, resumes.profileId))
        .where(
          and(
            eq(profiles.userId, userId),
            eq(resumeVersions.status, "ready"),
            isNull(resumes.deletedAt),
          ),
        )
        .orderBy(asc(resumes.createdAt), asc(resumes.id)),
    );
    return rows.map(({ id }) => id);
  },
);

/** Stored resume lifecycle; persistence values are parsed before leaving this module. */
const resumeStatusSchema = z.enum(["processing", "ready"]);

/**
 * One owned resume's version and its status; absent, deleted and not-owned resumes all return
 * undefined.
 */
export const findOwnedResumeVersion = Effect.fn("JobProcessing.findOwnedResumeVersion")(function* ({
  userId,
  resumeId,
}: Pick<MatchJobInput, "userId" | "resumeId">): Effect.fn.Return<
  { resumeVersionId: string; status: z.infer<typeof resumeStatusSchema> } | undefined,
  JobStoreError
> {
  const [row] = yield* jobStoreQuery("findOwnedResumeVersion", () =>
    db
      .select({ resumeVersionId: resumeVersions.id, status: resumeVersions.status })
      .from(resumeVersions)
      .innerJoin(resumes, originalVersionOfResume)
      .innerJoin(profiles, eq(profiles.id, resumes.profileId))
      .where(and(eq(resumes.id, resumeId), eq(profiles.userId, userId), isNull(resumes.deletedAt))),
  );
  if (!row) return undefined;
  const status = resumeStatusSchema.safeParse(row.status);
  if (!status.success) {
    return yield* new JobStoreFailed({
      operation: "findOwnedResumeVersion",
      code: "INVALID_RESUME_STATUS",
      cause: status.error,
    });
  }
  return { resumeVersionId: row.resumeVersionId, status: status.data };
});

/** A ready resume version's content; undefined unless ready and its resume is not deleted. */
export const findReadyResumeVersion = Effect.fn("JobProcessing.findReadyResumeVersion")(function* (
  resumeVersionId: string,
): Effect.fn.Return<{ markdown: string; structured: StructuredResume } | undefined, JobStoreError> {
  const [row] = yield* jobStoreQuery("findReadyResumeVersion", () =>
    db
      .select({ markdown: resumeVersions.markdown, structured: resumeVersions.structured })
      .from(resumeVersions)
      .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
      .where(
        and(
          eq(resumeVersions.id, resumeVersionId),
          eq(resumeVersions.status, "ready"),
          isNull(resumes.deletedAt),
        ),
      ),
  );
  if (!row?.markdown || !row.structured) return undefined;
  return { markdown: row.markdown, structured: structuredResumeSchema.parse(row.structured) };
});

/** Whether the job is stored; absence is ordinary: the job has not been fetched yet. */
export const isJobStored = Effect.fn("JobFetching.isJobStored")(function* (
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
export const saveFetchedJob = Effect.fn("JobFetching.saveFetchedJob")(function* ({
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

/** A job's preparation results so far; each is complete or absent. */
const jobPreparationSchema = storedJobPreparationSchema.pick({
  structured: true,
  classifierResults: true,
});
type JobPreparation = z.infer<typeof jobPreparationSchema>;

/** A stored job's Job Markdown and its preparation results so far; throws when the job is absent. */
export const findJobPreparation = Effect.fn("JobPreparation.findJobPreparation")(function* (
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

/** A stored job with its preparation so far; undefined when the job is not stored. */
export const getJobPreparation = Effect.fn("JobPreparation.getJobPreparation")(function* (
  jobId: string,
): Effect.fn.Return<StoredJobPreparation | undefined, JobStoreError> {
  const [row] = yield* jobStoreQuery("getJobPreparation", () =>
    db
      .select({
        id: jobs.id,
        title: jobs.title,
        company: jobs.company,
        url: jobs.url,
        datePosted: jobs.datePosted,
        structured: jobs.structured,
        classifierResults: jobs.classifierResults,
      })
      .from(jobs)
      .where(eq(jobs.id, jobId)),
  );
  if (!row) return undefined;
  return storedJobPreparationSchema.parse({
    ...row,
    datePosted: row.datePosted.toISOString(),
    classifierResults: row.classifierResults ?? {},
  });
});

/** Whether the job is stored with its structured job: prepared for matching. */
export const isJobStructured = Effect.fn("JobPreparation.isJobStructured")(function* (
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

/**
 * Stores preparation results that are still absent, atomically: a stored structured job and
 * stored classifier results win over these, so concurrent losers must read the stored winners.
 */
export const saveJobPreparation = Effect.fn("JobPreparation.saveJobPreparation")(function* (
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
          structured: sql`coalesce(${jobs.structured}, ${structured}::jsonb)`,
        }),
        classifierResults: sql`${classifierResults}::jsonb || coalesce(${jobs.classifierResults}, '{}'::jsonb)`,
      })
      .where(eq(jobs.id, jobId)),
  );
});

/** A match: criterion assessments with the month they are as of; stored whole or absent. */
const matchSchema = z.object({
  asOf: yearMonthSchema,
  criterionAssessments: criterionAssessmentSchema.array(),
});

/** A match: criterion assessments with the month they are as of; stored whole or absent. */
export type Match = z.infer<typeof matchSchema>;

/** Match classifier results; each is its own result and absent until computed. */
const matchClassifierResultsSchema = resumeJobClassifierResultsSchema;
/** Persisted match classifier results, keyed by classifier. */
export type MatchClassifierResults = z.infer<typeof matchClassifierResultsSchema>;

/** Classifiers whose results are stored with a version's match: they read both Markdowns. */
export type MatchClassifierId = keyof MatchClassifierResults;

/** Every match classifier. */
export const matchClassifierIds = matchClassifierResultsSchema.keyof().options;

/** A resume version's stored results for one job: its match and match classifier results. */
interface ResumeJobResults {
  match?: Match;
  classifierResults: MatchClassifierResults;
}

/*
 * These writes own match status: processing before a match, ready once stored, failed when
 * matching ends without one. A stored match stays ready until recompute starts; triage is kept.
 */
const entryKey = (resumeVersionId: string, jobId: string) =>
  and(eq(resumeVersionJobs.resumeVersionId, resumeVersionId), eq(resumeVersionJobs.jobId, jobId));

/** No match is stored on the entry. */
const unmatched = sql`${resumeVersionJobs.criterionAssessments} is null`;

/** The version's stored results for the job; undefined when none are stored. */
export const findResumeJobResults = Effect.fn("JobListEntry.findResumeJobResults")(function* (
  resumeVersionId: string,
  jobId: string,
): Effect.fn.Return<ResumeJobResults | undefined, JobStoreError> {
  const [row] = yield* jobStoreQuery("findResumeJobResults", () =>
    db
      .select({
        asOf: resumeVersionJobs.matchedAsOf,
        criterionAssessments: resumeVersionJobs.criterionAssessments,
        classifierResults: resumeVersionJobs.classifierResults,
      })
      .from(resumeVersionJobs)
      .where(entryKey(resumeVersionId, jobId)),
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

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Writes a version's results for a job in one transaction that also adds the job to the owning
 * profile's job list; existing triage is kept.
 */
function writeResults(
  operation: string,
  resumeVersionId: string,
  jobId: string,
  write: (tx: Transaction) => PromiseLike<unknown>,
) {
  return jobStoreQuery(operation, () =>
    db.transaction(async (tx) => {
      const [owner] = await tx
        .select({ profileId: resumes.profileId })
        .from(resumeVersions)
        .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
        .where(eq(resumeVersions.id, resumeVersionId));
      if (owner) {
        await tx
          .insert(profileJobs)
          .values({ profileId: owner.profileId, jobId })
          .onConflictDoNothing();
      }
      await write(tx);
    }),
  );
}

/**
 * Marks matching as started: stores the version's results for the job as processing, or makes a
 * failed entry processing again. A stored match stays ready, unless `recompute`, which removes it.
 */
export function startMatch(
  resumeVersionId: string,
  jobId: string,
  { recompute }: { recompute: boolean },
) {
  return writeResults("startMatch", resumeVersionId, jobId, (tx) =>
    tx
      .insert(resumeVersionJobs)
      .values({ resumeVersionId, jobId, matchStatus: "processing" })
      .onConflictDoUpdate({
        target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
        set: recompute
          ? { matchStatus: "processing", matchedAsOf: null, criterionAssessments: null }
          : { matchStatus: "processing" },
        ...(!recompute && { setWhere: unmatched }),
      }),
  );
}

/** Stores the match and makes the entry ready, unless a match is stored: the stored one wins. */
export function storeMatch(resumeVersionId: string, jobId: string, match: Match) {
  const stored = {
    matchStatus: "ready" as const,
    matchedAsOf: match.asOf,
    criterionAssessments: match.criterionAssessments,
  };
  return writeResults("storeMatch", resumeVersionId, jobId, (tx) =>
    tx
      .insert(resumeVersionJobs)
      .values({ resumeVersionId, jobId, ...stored })
      .onConflictDoUpdate({
        target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
        set: stored,
        setWhere: unmatched,
      }),
  );
}

/** Marks matching as ended without a match: failed, unless a match is stored, which stays ready. */
export function markMatchFailed(resumeVersionId: string, jobId: string) {
  return writeResults("markMatchFailed", resumeVersionId, jobId, (tx) =>
    tx
      .insert(resumeVersionJobs)
      .values({ resumeVersionId, jobId, matchStatus: "failed" })
      .onConflictDoUpdate({
        target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
        set: { matchStatus: "failed" },
        setWhere: unmatched,
      }),
  );
}

/**
 * Stores one match classifier result, storing the version's results as processing when absent; the match status is otherwise kept. A stored result wins, unless `replace`.
 */
export function storeClassifierResult<K extends MatchClassifierId>(
  resumeVersionId: string,
  jobId: string,
  classifier: K,
  result: NonNullable<MatchClassifierResults[K]>,
  { replace }: { replace: boolean },
) {
  const stored = sql`coalesce(${resumeVersionJobs.classifierResults}, '{}'::jsonb)`;
  const computed = sql`excluded.classifier_results`;
  return writeResults("storeClassifierResult", resumeVersionId, jobId, (tx) =>
    tx
      .insert(resumeVersionJobs)
      .values({
        resumeVersionId,
        jobId,
        matchStatus: "processing",
        classifierResults: { [classifier]: result },
      })
      .onConflictDoUpdate({
        target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
        // jsonb `||` keeps the right operand's keys.
        set: {
          classifierResults: replace
            ? sql`${stored} || ${computed}`
            : sql`${computed} || ${stored}`,
        },
      }),
  );
}
