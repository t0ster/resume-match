export * as JobProcessingStore from "./store";

import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import type { UserId } from "#lib/auth";
import type {
  JobClassifierResults,
  MatchClassifierId,
  MatchClassifierResults,
} from "#packages/classify/schema";
import {
  jobs,
  profiles,
  profileJobs,
  resumeVersionJobs,
  resumeVersions,
  resumes,
} from "#packages/db/schema";
import { Database } from "#packages/db/service";
import type { FetchedJob } from "#packages/job-sources/schema";
import {
  type CriterionAssessment,
  criterionAssessmentSchema,
} from "#packages/matching-core/schema";
import { type ResumeVersionId, resumeVersionIdSchema } from "#packages/profile/schema";
import {
  type JobId,
  jobIdSchema,
  type StructuredJob,
  structuredJobSchema,
} from "#packages/structured-job/schema";
import { type StructuredResume, structuredResumeSchema } from "#packages/structured-resume/schema";

import { type JobSummary, type RecomputeMatchInput } from "../schema";

/** A job's preparation results so far; each is complete or absent. */
type JobPreparation = {
  structured: StructuredJob | null;
  classifierResults: JobClassifierResults;
};

/**
 * A match's criterion assessments and the month ("YYYY-MM") they are as of; stored
 * whole or absent.
 */
type DatedCriterionAssessments = {
  asOf: string;
  criterionAssessments: readonly CriterionAssessment[];
};

/**
 * A stored match: a resume version's criterion assessments against one job, once stored, and its
 * match classifier results.
 */
interface Match {
  assessments?: DatedCriterionAssessments;
  classifierResults: MatchClassifierResults;
}

export interface Interface {
  /** The 100 latest stored jobs, newest posting first. */
  readonly listLatestJobs: () => Effect.Effect<ReadonlyArray<JobSummary>>;
  /**
   * Snapshot of the versions of the user's ready, non-deleted resumes, oldest resume first;
   * processing resumes are skipped.
   */
  readonly listReadyResumeVersionIds: (userId: UserId) => Effect.Effect<ResumeVersionId[]>;
  /**
   * One owned resume's version and its status; absent, deleted and not-owned resumes all return
   * undefined.
   */
  readonly findOwnedResumeVersion: (
    input: Pick<RecomputeMatchInput, "userId" | "resumeId">,
  ) => Effect.Effect<
    { resumeVersionId: ResumeVersionId; status: "processing" | "ready" | "failed" } | undefined
  >;
  /** A ready resume version's content; undefined unless ready and its resume is not deleted. */
  readonly findReadyResumeVersion: (
    resumeVersionId: ResumeVersionId,
  ) => Effect.Effect<{ markdown: string; structured: StructuredResume } | undefined>;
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
  /** The version's stored match for the job; undefined when none is stored. */
  readonly findMatch: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<Match | undefined>;
  /**
   * Marks matching as started: stores the version's match for the job as processing, or makes a
   * failed match processing again. Stored criterion assessments keep the match ready, unless
   * `recompute`, which removes them; match classifier results are kept.
   */
  readonly startMatching: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
    options: { recompute: boolean },
  ) => Effect.Effect<void>;
  /**
   * Stores the criterion assessments and makes the match ready, unless assessments are stored: the
   * stored ones win.
   */
  readonly storeCriterionAssessments: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
    assessments: DatedCriterionAssessments,
  ) => Effect.Effect<void>;
  /**
   * Marks matching as ended without criterion assessments: failed, unless assessments are stored,
   * which keep the match ready.
   */
  readonly markMatchingFailed: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<void>;
  /**
   * Stores one match classifier result, storing the match as processing when absent; the
   * assessment status is otherwise kept. A stored result wins, unless `replace`.
   */
  readonly storeClassifierResult: <K extends MatchClassifierId>(
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
    classifier: K,
    result: NonNullable<MatchClassifierResults[K]>,
    options: { replace: boolean },
  ) => Effect.Effect<void>;
}

/** Native job persistence; fetching, computation and durable orchestration stay with callers. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-processing/JobProcessingStore",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;
    /** Jobs returned by {@link listLatestJobs}. */
    const latestJobsLimit = 100;

    /** Joins a resume version to its resume when it is the resume's original version. */
    const originalVersionOfResume = and(
      eq(resumes.id, resumeVersions.resumeId),
      isNull(resumeVersions.parentId),
    );

    /*
     * These writes own the assessment status: processing before criterion assessments, ready once
     * they are stored, failed when matching ends without them. Stored assessments keep the match
     * ready until recompute starts; triage is kept.
     */
    const matchKey = (resumeVersionId: ResumeVersionId, jobId: JobId) =>
      and(
        eq(resumeVersionJobs.resumeVersionId, resumeVersionId),
        eq(resumeVersionJobs.jobId, jobId),
      );

    /** No criterion assessments are stored on the match. */
    const assessmentsAbsent = sql`${resumeVersionJobs.criterionAssessments} is null`;

    type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

    /**
     * Writes a match in one transaction that also adds the job to the owning profile's job list;
     * existing triage is kept.
     */
    function writeMatch(
      resumeVersionId: ResumeVersionId,
      jobId: JobId,
      write: (tx: Transaction) => Effect.Effect<unknown, EffectDrizzleQueryError>,
    ) {
      return db.transaction((tx) =>
        Effect.gen(function* () {
          const [owner] = yield* tx
            .select({ profileId: resumes.profileId })
            .from(resumeVersions)
            .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
            .where(eq(resumeVersions.id, resumeVersionId));
          if (owner) {
            // shortcut: matching still runs for jobs deleted from the trash when re-imported; skip them in findReadyResumeVersion if that cost shows up.
            yield* tx
              .insert(profileJobs)
              .values({ profileId: owner.profileId, jobId })
              .onConflictDoNothing();
          }
          yield* write(tx);
        }),
      );
    }

    return Service.of({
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
      listReadyResumeVersionIds: Effect.fn("listReadyResumeVersionIds")(function* (userId) {
        const rows = yield* db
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
          .orderBy(asc(resumes.createdAt), asc(resumes.id));
        return yield* Effect.forEach(rows, ({ id }) => decodeResumeVersionId(id));
      }, Effect.orDie),
      findOwnedResumeVersion: Effect.fn("findOwnedResumeVersion")(function* ({ userId, resumeId }) {
        const [row] = yield* db
          .select({ resumeVersionId: resumeVersions.id, status: resumeVersions.status })
          .from(resumeVersions)
          .innerJoin(resumes, originalVersionOfResume)
          .innerJoin(profiles, eq(profiles.id, resumes.profileId))
          .where(
            and(eq(resumes.id, resumeId), eq(profiles.userId, userId), isNull(resumes.deletedAt)),
          );
        if (!row) return undefined;
        return { ...row, resumeVersionId: yield* decodeResumeVersionId(row.resumeVersionId) };
      }, Effect.orDie),
      findReadyResumeVersion: Effect.fn("findReadyResumeVersion")(function* (resumeVersionId) {
        const [row] = yield* db
          .select({ markdown: resumeVersions.markdown, structured: resumeVersions.structured })
          .from(resumeVersions)
          .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
          .where(
            and(
              eq(resumeVersions.id, resumeVersionId),
              eq(resumeVersions.status, "ready"),
              isNull(resumes.deletedAt),
            ),
          );
        if (!row?.markdown || !row.structured) return undefined;
        return {
          markdown: row.markdown,
          structured: yield* decodeStructuredResume(row.structured),
        };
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
      findMatch: Effect.fn("findMatch")(function* (resumeVersionId, jobId) {
        const [row] = yield* db
          .select({
            asOf: resumeVersionJobs.assessedAsOf,
            criterionAssessments: resumeVersionJobs.criterionAssessments,
            classifierResults: resumeVersionJobs.classifierResults,
          })
          .from(resumeVersionJobs)
          .where(matchKey(resumeVersionId, jobId));
        if (!row) return undefined;
        const { asOf, criterionAssessments, classifierResults } = row;
        if (criterionAssessments !== null && asOf === null) {
          return yield* Effect.die(new Error("Stored match has assessments but no as-of month"));
        }
        return {
          ...(criterionAssessments !== null &&
            asOf !== null && {
              assessments: {
                asOf,
                criterionAssessments: yield* decodeCriterionAssessments(criterionAssessments),
              },
            }),
          classifierResults: classifierResults ?? {},
        };
      }, Effect.orDie),
      startMatching: Effect.fn("startMatching")(function* (resumeVersionId, jobId, { recompute }) {
        return yield* writeMatch(resumeVersionId, jobId, (tx) =>
          tx
            .insert(resumeVersionJobs)
            .values({ resumeVersionId, jobId, assessmentStatus: "processing" })
            .onConflictDoUpdate({
              target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
              set: recompute
                ? { assessmentStatus: "processing", assessedAsOf: null, criterionAssessments: null }
                : { assessmentStatus: "processing" },
              ...(!recompute && { setWhere: assessmentsAbsent }),
            }),
        );
      }, Effect.orDie),
      storeCriterionAssessments: Effect.fn("storeCriterionAssessments")(function* (
        resumeVersionId,
        jobId,
        assessments,
      ) {
        const stored = {
          assessmentStatus: "ready" as const,
          assessedAsOf: assessments.asOf,
          criterionAssessments: assessments.criterionAssessments,
        };
        return yield* writeMatch(resumeVersionId, jobId, (tx) =>
          tx
            .insert(resumeVersionJobs)
            .values({ resumeVersionId, jobId, ...stored })
            .onConflictDoUpdate({
              target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
              set: stored,
              setWhere: assessmentsAbsent,
            }),
        );
      }, Effect.orDie),
      markMatchingFailed: Effect.fn("markMatchingFailed")(function* (resumeVersionId, jobId) {
        return yield* writeMatch(resumeVersionId, jobId, (tx) =>
          tx
            .insert(resumeVersionJobs)
            .values({ resumeVersionId, jobId, assessmentStatus: "failed" })
            .onConflictDoUpdate({
              target: [resumeVersionJobs.resumeVersionId, resumeVersionJobs.jobId],
              set: { assessmentStatus: "failed" },
              setWhere: assessmentsAbsent,
            }),
        );
      }, Effect.orDie),
      storeClassifierResult: Effect.fn("storeClassifierResult")(function* <
        K extends MatchClassifierId,
      >(
        resumeVersionId: ResumeVersionId,
        jobId: JobId,
        classifier: K,
        result: NonNullable<MatchClassifierResults[K]>,
        { replace }: { replace: boolean },
      ) {
        const stored = sql`coalesce(${resumeVersionJobs.classifierResults}, '{}'::jsonb)`;
        const computed = sql`excluded.classifier_results`;
        return yield* writeMatch(resumeVersionId, jobId, (tx) =>
          tx
            .insert(resumeVersionJobs)
            .values({
              resumeVersionId,
              jobId,
              // Processing until the paired matching settles it: for a ready resume, assessCriterions
              // always ends ready or failed.
              assessmentStatus: "processing",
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
      }, Effect.orDie),
    });
  }),
);

// Stored data is decoded with its owners' schemas; bad stored data is a defect. JSON columns
// holding IDs are decoded whole (#16).
const decodeJobId = (id: string) => Schema.decodeUnknownEffect(jobIdSchema)(id).pipe(Effect.orDie);
const decodeResumeVersionId = (id: string) =>
  Schema.decodeUnknownEffect(resumeVersionIdSchema)(id).pipe(Effect.orDie);
const decodeStructuredJob = (value: unknown) =>
  Schema.decodeUnknownEffect(structuredJobSchema)(value).pipe(Effect.orDie);
const decodeStructuredResume = (value: unknown) =>
  Schema.decodeUnknownEffect(structuredResumeSchema)(value).pipe(Effect.orDie);
const decodeCriterionAssessments = (value: unknown) =>
  Schema.decodeUnknownEffect(Schema.Array(criterionAssessmentSchema))(value).pipe(Effect.orDie);
