import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { Context, Effect, Layer } from "effect";
import type { SqlError } from "effect/sql/SqlError";
import { z } from "zod";

import { yearMonthSchema } from "#lib/dates";
import { resumeJobClassifierResultsSchema } from "#packages/classify/schema";
import { EffectDatabase } from "#packages/db/effect-database";
import { normalizeDatabaseError } from "#packages/db/query-error";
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

/** A job's preparation results so far; each is complete or absent. */
const jobPreparationSchema = storedJobPreparationSchema.pick({
  structured: true,
  classifierResults: true,
});
type JobPreparation = z.infer<typeof jobPreparationSchema>;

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

/** Native job persistence; fetching, computation and durable orchestration stay with callers. */
export class JobProcessingStore extends Context.Service<
  JobProcessingStore,
  {
    readonly listLatestJobs: () => Effect.Effect<JobSummary[], SqlError>;
    readonly listReadyResumeVersionIds: (userId: string) => Effect.Effect<string[], SqlError>;
    readonly findOwnedResumeVersion: (
      input: Pick<MatchJobInput, "userId" | "resumeId">,
    ) => Effect.Effect<
      { resumeVersionId: string; status: "processing" | "ready" } | undefined,
      SqlError
    >;
    readonly findReadyResumeVersion: (
      resumeVersionId: string,
    ) => Effect.Effect<{ markdown: string; structured: StructuredResume } | undefined, SqlError>;
    readonly isJobStored: (jobId: string) => Effect.Effect<boolean, SqlError>;
    readonly saveFetchedJob: (job: FetchedJob) => Effect.Effect<void, SqlError>;
    readonly findJobPreparation: (
      jobId: string,
    ) => Effect.Effect<JobPreparation & { markdown: string }, SqlError>;
    readonly getJobPreparation: (
      jobId: string,
    ) => Effect.Effect<StoredJobPreparation | undefined, SqlError>;
    readonly isJobStructured: (jobId: string) => Effect.Effect<boolean, SqlError>;
    readonly saveJobPreparation: (
      jobId: string,
      preparation: { structured?: StructuredJob } & Pick<JobPreparation, "classifierResults">,
    ) => Effect.Effect<void, SqlError>;
    readonly findResumeJobResults: (
      resumeVersionId: string,
      jobId: string,
    ) => Effect.Effect<ResumeJobResults | undefined, SqlError>;
    readonly startMatch: (
      resumeVersionId: string,
      jobId: string,
      options: { recompute: boolean },
    ) => Effect.Effect<void, SqlError>;
    readonly storeMatch: (
      resumeVersionId: string,
      jobId: string,
      match: Match,
    ) => Effect.Effect<void, SqlError>;
    readonly markMatchFailed: (
      resumeVersionId: string,
      jobId: string,
    ) => Effect.Effect<void, SqlError>;
    readonly storeClassifierResult: <K extends MatchClassifierId>(
      resumeVersionId: string,
      jobId: string,
      classifier: K,
      result: NonNullable<MatchClassifierResults[K]>,
      options: { replace: boolean },
    ) => Effect.Effect<void, SqlError>;
  }
>()("resume-match/JobProcessingStore") {}

/** Construct job persistence from the process-owned native database. */
export const jobProcessingStoreLayer = Layer.effect(
  JobProcessingStore,
  Effect.gen(function* () {
    const db = yield* EffectDatabase;
    /** Jobs returned by {@link listLatestJobs}. */
    const latestJobsLimit = 100;

    /** The latest {@link latestJobsLimit} stored jobs, newest posting first. */
    const listLatestJobs = Effect.fn("JobProcessing.listLatestJobs")(function* (): Effect.fn.Return<
      JobSummary[],
      SqlError
    > {
      const rows = yield* normalizeDatabaseError(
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
    });

    /** Joins a resume version to its resume when it is the resume's original version. */
    const originalVersionOfResume = and(
      eq(resumes.id, resumeVersions.resumeId),
      isNull(resumeVersions.parentId),
    );

    /**
     * Snapshot of the versions of the user's ready, non-deleted resumes, oldest resume first;
     * processing resumes are skipped.
     */
    const listReadyResumeVersionIds = Effect.fn("JobProcessing.listReadyResumeVersionIds")(
      function* (userId: string): Effect.fn.Return<string[], SqlError> {
        const rows = yield* normalizeDatabaseError(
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
    const findOwnedResumeVersion = Effect.fn("JobProcessing.findOwnedResumeVersion")(function* ({
      userId,
      resumeId,
    }: Pick<MatchJobInput, "userId" | "resumeId">): Effect.fn.Return<
      { resumeVersionId: string; status: z.infer<typeof resumeStatusSchema> } | undefined,
      SqlError
    > {
      const [row] = yield* normalizeDatabaseError(
        db
          .select({ resumeVersionId: resumeVersions.id, status: resumeVersions.status })
          .from(resumeVersions)
          .innerJoin(resumes, originalVersionOfResume)
          .innerJoin(profiles, eq(profiles.id, resumes.profileId))
          .where(
            and(eq(resumes.id, resumeId), eq(profiles.userId, userId), isNull(resumes.deletedAt)),
          ),
      );
      if (!row) return undefined;
      const status = resumeStatusSchema.safeParse(row.status);
      if (!status.success) {
        throw new Error("Stored resume has invalid status", { cause: status.error });
      }
      return { resumeVersionId: row.resumeVersionId, status: status.data };
    });

    /** A ready resume version's content; undefined unless ready and its resume is not deleted. */
    const findReadyResumeVersion = Effect.fn("JobProcessing.findReadyResumeVersion")(function* (
      resumeVersionId: string,
    ): Effect.fn.Return<{ markdown: string; structured: StructuredResume } | undefined, SqlError> {
      const [row] = yield* normalizeDatabaseError(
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
    const isJobStored = Effect.fn("JobFetching.isJobStored")(function* (
      jobId: string,
    ): Effect.fn.Return<boolean, SqlError> {
      const rows = yield* normalizeDatabaseError(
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
    }: FetchedJob): Effect.fn.Return<void, SqlError> {
      const fetchState = { lastFetchedAt: new Date(job.lastFetchedAt), offline: job.offline };
      yield* normalizeDatabaseError(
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

    /** A stored job's Job Markdown and its preparation results so far; throws when the job is absent. */
    const findJobPreparation = Effect.fn("JobPreparation.findJobPreparation")(function* (
      jobId: string,
    ): Effect.fn.Return<JobPreparation & { markdown: string }, SqlError> {
      const [row] = yield* normalizeDatabaseError(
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
    const getJobPreparation = Effect.fn("JobPreparation.getJobPreparation")(function* (
      jobId: string,
    ): Effect.fn.Return<StoredJobPreparation | undefined, SqlError> {
      const [row] = yield* normalizeDatabaseError(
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
    const isJobStructured = Effect.fn("JobPreparation.isJobStructured")(function* (
      jobId: string,
    ): Effect.fn.Return<boolean, SqlError> {
      const rows = yield* normalizeDatabaseError(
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
    const saveJobPreparation = Effect.fn("JobPreparation.saveJobPreparation")(function* (
      jobId: string,
      {
        structured,
        classifierResults,
      }: { structured?: StructuredJob } & Pick<JobPreparation, "classifierResults">,
    ): Effect.fn.Return<void, SqlError> {
      yield* normalizeDatabaseError(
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

    /*
     * These writes own match status: processing before a match, ready once stored, failed when
     * matching ends without one. A stored match stays ready until recompute starts; triage is kept.
     */
    const entryKey = (resumeVersionId: string, jobId: string) =>
      and(
        eq(resumeVersionJobs.resumeVersionId, resumeVersionId),
        eq(resumeVersionJobs.jobId, jobId),
      );

    /** No match is stored on the entry. */
    const unmatched = sql`${resumeVersionJobs.criterionAssessments} is null`;

    /** The version's stored results for the job; undefined when none are stored. */
    const findResumeJobResults = Effect.fn("JobListEntry.findResumeJobResults")(function* (
      resumeVersionId: string,
      jobId: string,
    ): Effect.fn.Return<ResumeJobResults | undefined, SqlError> {
      const [row] = yield* normalizeDatabaseError(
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
      resumeVersionId: string,
      jobId: string,
      write: (tx: Transaction) => Effect.Effect<unknown, EffectDrizzleQueryError>,
    ) {
      return normalizeDatabaseError(
        db.transaction((tx) =>
          Effect.gen(function* () {
            const [owner] = yield* tx
              .select({ profileId: resumes.profileId })
              .from(resumeVersions)
              .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
              .where(eq(resumeVersions.id, resumeVersionId));
            if (owner) {
              yield* tx
                .insert(profileJobs)
                .values({ profileId: owner.profileId, jobId })
                .onConflictDoNothing();
            }
            yield* write(tx);
          }),
        ),
      );
    }

    /**
     * Marks matching as started: stores the version's results for the job as processing, or makes a
     * failed entry processing again. A stored match stays ready, unless `recompute`, which removes it.
     */
    const startMatch = Effect.fn("JobProcessingStore.startMatch")(function* (
      resumeVersionId: string,
      jobId: string,
      { recompute }: { recompute: boolean },
    ) {
      return yield* writeResults(resumeVersionId, jobId, (tx) =>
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
    });

    /** Stores the match and makes the entry ready, unless a match is stored: the stored one wins. */
    const storeMatch = Effect.fn("JobProcessingStore.storeMatch")(function* (
      resumeVersionId: string,
      jobId: string,
      match: Match,
    ) {
      const stored = {
        matchStatus: "ready" as const,
        matchedAsOf: match.asOf,
        criterionAssessments: match.criterionAssessments,
      };
      return yield* writeResults(resumeVersionId, jobId, (tx) =>
        tx
          .insert(resumeVersionJobs)
          .values({ resumeVersionId, jobId, ...stored })
          .onConflictDoUpdate({
            target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
            set: stored,
            setWhere: unmatched,
          }),
      );
    });

    /** Marks matching as ended without a match: failed, unless a match is stored, which stays ready. */
    const markMatchFailed = Effect.fn("JobProcessingStore.markMatchFailed")(function* (
      resumeVersionId: string,
      jobId: string,
    ) {
      return yield* writeResults(resumeVersionId, jobId, (tx) =>
        tx
          .insert(resumeVersionJobs)
          .values({ resumeVersionId, jobId, matchStatus: "failed" })
          .onConflictDoUpdate({
            target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
            set: { matchStatus: "failed" },
            setWhere: unmatched,
          }),
      );
    });

    /**
     * Stores one match classifier result, storing the version's results as processing when absent; the match status is otherwise kept. A stored result wins, unless `replace`.
     */
    const storeClassifierResult = Effect.fn("JobProcessingStore.storeClassifierResult")(function* <
      K extends MatchClassifierId,
    >(
      resumeVersionId: string,
      jobId: string,
      classifier: K,
      result: NonNullable<MatchClassifierResults[K]>,
      { replace }: { replace: boolean },
    ) {
      const stored = sql`coalesce(${resumeVersionJobs.classifierResults}, '{}'::jsonb)`;
      const computed = sql`excluded.classifier_results`;
      return yield* writeResults(resumeVersionId, jobId, (tx) =>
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
    });

    return JobProcessingStore.of({
      listLatestJobs,
      listReadyResumeVersionIds,
      findOwnedResumeVersion,
      findReadyResumeVersion,
      isJobStored,
      saveFetchedJob,
      findJobPreparation,
      getJobPreparation,
      isJobStructured,
      saveJobPreparation,
      findResumeJobResults,
      startMatch,
      storeMatch,
      markMatchFailed,
      storeClassifierResult,
    });
  }),
);
