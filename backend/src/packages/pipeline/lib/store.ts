/**
 * Persistence of pipeline's tables: `job_analyses`, `resume_analyses`, `matches` and `import_log`.
 * Database failures are defects.
 */
export * as PipelineStore from "./store";

import { and, asc, eq, gt, inArray, isNotNull, type SQL, sql } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";

import type {
  JobClassifierId,
  JobClassifierResults,
  MatchClassifierId,
  MatchClassifierResults,
} from "#packages/classify/schema";
import { Database } from "#packages/db/service";
import {
  type CriterionAssessment,
  criterionAssessmentSchema,
} from "#packages/matching-core/schema";
import { type ProfileId, profileIdSchema, type ResumeVersionId } from "#packages/profile/schema";
import { type JobId, jobIdSchema, type StructuredJob } from "#packages/structured-job/schema";
import type { StructuredResume } from "#packages/structured-resume/schema";

import {
  type AssessmentStatus,
  type JobAnalysis,
  jobAnalysisSchema,
  type MatchChanged,
  matchChangedSchema,
  type MatchSummary,
  type ResumeAnalysis,
  resumeAnalysisSchema,
} from "../schema";
import { importLog, jobAnalyses, matches, resumeAnalyses } from "./tables";

/** One resume version, one job and the version's owner: what a match row is keyed and owned by. */
export interface MatchOwner {
  readonly resumeVersionId: ResumeVersionId;
  readonly jobId: JobId;
  readonly profileId: ProfileId;
}

/** A match's criterion assessments and the month ("YYYY-MM") they are as of; stored whole or absent. */
export interface DatedCriterionAssessments {
  readonly asOf: string;
  readonly criterionAssessments: readonly CriterionAssessment[];
}

/** A stored match's results: criterion assessments, once stored, and match classifier results. */
export interface StoredMatch {
  readonly assessments?: DatedCriterionAssessments;
  readonly classifierResults: MatchClassifierResults;
}

/** A stored match as its detail shows it. */
export interface MatchDetail {
  readonly assessmentStatus: AssessmentStatus;
  readonly asOf: string | null;
  readonly criterionAssessments: readonly CriterionAssessment[] | null;
}

/** Reads and writes of pipeline's tables. */
export interface Interface {
  // ---- job analyses
  /** The job's stored analysis; undefined while nothing is stored for it. */
  readonly getJobAnalysis: (jobId: JobId) => Effect.Effect<JobAnalysis | undefined>;
  /** The stored analyses of any of the jobs; jobs without one are left out. */
  readonly findJobAnalyses: (
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<JobAnalysis>>;
  /** Stores the structured job unless one is stored: the stored one wins. Bumps the revision. */
  readonly saveStructuredJob: (jobId: JobId, structured: StructuredJob) => Effect.Effect<void>;
  /** Stores one job classifier result unless one is stored: the stored one wins. Bumps the revision. */
  readonly saveJobClassifierResult: <K extends JobClassifierId>(
    jobId: JobId,
    classifier: K,
    result: NonNullable<JobClassifierResults[K]>,
  ) => Effect.Effect<void>;

  // ---- resume analyses
  /** The stored analyses of any of the versions; versions without one are left out. */
  readonly findResumeAnalyses: (
    resumeVersionIds: ReadonlyArray<ResumeVersionId>,
  ) => Effect.Effect<ReadonlyArray<ResumeAnalysis>>;
  /** Marks the version's analysis processing: inserts it, or retries a failed one; a ready one is kept. */
  readonly startResumeAnalysis: (
    resumeVersionId: ResumeVersionId,
    profileId: ProfileId,
  ) => Effect.Effect<void>;
  /** Stores the structured resume and makes the analysis ready, unless one is stored. */
  readonly completeResumeAnalysis: (
    resumeVersionId: ResumeVersionId,
    structured: StructuredResume,
  ) => Effect.Effect<void>;
  /** Marks a processing analysis failed: analysis ended without a structured resume. */
  readonly failResumeAnalysis: (resumeVersionId: ResumeVersionId) => Effect.Effect<void>;

  // ---- matches
  /** The version's stored match for the job; undefined when none is stored. */
  readonly findStoredMatch: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<StoredMatch | undefined>;
  /** The profile's version's match for the job, as its detail shows it; undefined otherwise. */
  readonly findMatch: (
    profileId: ProfileId,
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<MatchDetail | undefined>;
  /** The match's current list facts and revision; undefined while no match is stored. */
  readonly findMatchChange: (
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<MatchChanged | undefined>;
  /** Which of the versions have a stored match for the job. */
  readonly findMatchedVersionIds: (
    resumeVersionIds: ReadonlyArray<ResumeVersionId>,
    jobId: JobId,
  ) => Effect.Effect<ReadonlyArray<ResumeVersionId>>;
  /**
   * Marks matching as started: stores the match as processing, or makes a failed match processing
   * again. Stored criterion assessments keep the match ready; match classifier results are kept.
   */
  readonly startMatching: (owner: MatchOwner) => Effect.Effect<void>;
  /**
   * Stores the criterion assessments with their summary and makes the match ready, unless
   * assessments are stored: the stored ones win.
   */
  readonly storeCriterionAssessments: (
    owner: MatchOwner,
    assessments: DatedCriterionAssessments & { summary: MatchSummary },
  ) => Effect.Effect<void>;
  /**
   * Marks matching as ended without criterion assessments: failed, unless assessments are stored,
   * which keep the match ready.
   */
  readonly markMatchingFailed: (owner: MatchOwner) => Effect.Effect<void>;
  /**
   * Stores one match classifier result, storing the match as processing when absent; the
   * assessment status is otherwise kept. A stored result wins.
   */
  readonly storeClassifierResult: <K extends MatchClassifierId>(
    owner: MatchOwner,
    classifier: K,
    result: NonNullable<MatchClassifierResults[K]>,
  ) => Effect.Effect<void>;

  // ---- import log
  /** Records that the profile imported the job; repeats keep the first import. */
  readonly recordImport: (profileId: ProfileId, jobId: JobId) => Effect.Effect<void>;
  /** The import log is the boundary for matching, including direct step retries. */
  readonly hasImportedJob: (profileId: ProfileId, jobId: JobId) => Effect.Effect<boolean>;
  /** Up to `limit` profiles that imported the job, by profile ID, after `afterProfileId` (keyset). */
  readonly listImporters: (
    jobId: JobId,
    afterProfileId: ProfileId | null,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<ProfileId>>;
  /**
   * Up to `limit` of the profile's imported jobs that have their structured job, by job ID, after
   * `afterJobId` when given (keyset).
   */
  readonly listImportedStructuredJobIds: (
    profileId: ProfileId,
    afterJobId: JobId | null,
    limit: number,
    targetJobId: JobId | null,
  ) => Effect.Effect<ReadonlyArray<JobId>>;
}

/** Persistence of pipeline's tables; computation and durable orchestration stay with callers. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/pipeline/PipelineStore",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;

    /** Inserts the job's analysis, or applies `set` to the stored one, bumping its revision. */
    const upsertAnalysis = Effect.fnUntraced(function* (
      jobId: JobId,
      values: Pick<typeof jobAnalyses.$inferInsert, "structured" | "classifierResults">,
      set: { structured: SQL } | { classifierResults: SQL },
    ) {
      yield* db
        .insert(jobAnalyses)
        .values({ jobId, ...values })
        .onConflictDoUpdate({
          target: jobAnalyses.jobId,
          set: { ...set, revision: sql`${jobAnalyses.revision} + 1` },
        });
    });

    const matchKey = (resumeVersionId: ResumeVersionId, jobId: JobId) =>
      and(eq(matches.resumeVersionId, resumeVersionId), eq(matches.jobId, jobId));

    /** No criterion assessments are stored on the match. */
    const assessmentsAbsent = sql`${matches.criterionAssessments} is null`;
    const nextMatchRevision = sql`${matches.revision} + 1`;
    const matchTarget = [matches.resumeVersionId, matches.jobId];

    return Service.of({
      getJobAnalysis: Effect.fn("getJobAnalysis")(function* (jobId) {
        const [row] = yield* db
          .select(analysisColumns)
          .from(jobAnalyses)
          .where(eq(jobAnalyses.jobId, jobId));
        return row && (yield* decodeAnalysis(row));
      }, Effect.orDie),
      findJobAnalyses: Effect.fn("findJobAnalyses")(function* (jobIds) {
        if (jobIds.length === 0) return [];
        const rows = yield* db
          .select(analysisColumns)
          .from(jobAnalyses)
          .where(inArray(jobAnalyses.jobId, [...jobIds]));
        return yield* Effect.forEach(rows, decodeAnalysis);
      }, Effect.orDie),
      saveStructuredJob: Effect.fn("saveStructuredJob")(
        (jobId, structured) =>
          upsertAnalysis(
            jobId,
            { structured },
            { structured: sql`coalesce(${jobAnalyses.structured}, excluded.structured)` },
          ),
        Effect.orDie,
      ),
      saveJobClassifierResult: Effect.fn("saveJobClassifierResult")(
        (jobId, classifier, result) =>
          upsertAnalysis(
            jobId,
            { classifierResults: { [classifier]: result } },
            // jsonb `||` keeps the right operand's keys: a stored result wins.
            {
              classifierResults: sql`excluded.classifier_results || ${jobAnalyses.classifierResults}`,
            },
          ),
        Effect.orDie,
      ),
      findResumeAnalyses: Effect.fn("findResumeAnalyses")(function* (resumeVersionIds) {
        if (resumeVersionIds.length === 0) return [];
        const rows = yield* db
          .select({
            resumeVersionId: resumeAnalyses.resumeVersionId,
            profileId: resumeAnalyses.profileId,
            status: resumeAnalyses.status,
            structured: resumeAnalyses.structured,
          })
          .from(resumeAnalyses)
          .where(inArray(resumeAnalyses.resumeVersionId, [...resumeVersionIds]));
        return yield* Effect.forEach(rows, (row) =>
          Schema.decodeUnknownEffect(resumeAnalysisSchema)(row),
        );
      }, Effect.orDie),
      startResumeAnalysis: Effect.fn("startResumeAnalysis")(function* (resumeVersionId, profileId) {
        yield* db
          .insert(resumeAnalyses)
          .values({ resumeVersionId, profileId, status: "processing" })
          .onConflictDoUpdate({
            target: resumeAnalyses.resumeVersionId,
            set: { status: "processing" },
            setWhere: eq(resumeAnalyses.status, "failed"),
          });
      }, Effect.orDie),
      completeResumeAnalysis: Effect.fn("completeResumeAnalysis")(function* (
        resumeVersionId,
        structured,
      ) {
        yield* db
          .update(resumeAnalyses)
          .set({ status: "ready", structured })
          .where(
            and(
              eq(resumeAnalyses.resumeVersionId, resumeVersionId),
              sql`${resumeAnalyses.status} <> 'ready'`,
            ),
          );
      }, Effect.orDie),
      failResumeAnalysis: Effect.fn("failResumeAnalysis")(function* (resumeVersionId) {
        yield* db
          .update(resumeAnalyses)
          .set({ status: "failed" })
          .where(
            and(
              eq(resumeAnalyses.resumeVersionId, resumeVersionId),
              eq(resumeAnalyses.status, "processing"),
            ),
          );
      }, Effect.orDie),
      findStoredMatch: Effect.fn("findStoredMatch")(function* (resumeVersionId, jobId) {
        const [row] = yield* db
          .select({
            asOf: matches.assessedAsOf,
            criterionAssessments: matches.criterionAssessments,
            classifierResults: matches.classifierResults,
          })
          .from(matches)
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
      findMatch: Effect.fn("findMatch")(function* (profileId, resumeVersionId, jobId) {
        const [row] = yield* db
          .select({
            assessmentStatus: matches.assessmentStatus,
            asOf: matches.assessedAsOf,
            criterionAssessments: matches.criterionAssessments,
          })
          .from(matches)
          .where(and(matchKey(resumeVersionId, jobId), eq(matches.profileId, profileId)));
        if (!row) return undefined;
        return {
          ...row,
          criterionAssessments:
            row.criterionAssessments === null
              ? null
              : yield* decodeCriterionAssessments(row.criterionAssessments),
        };
      }, Effect.orDie),
      findMatchChange: Effect.fn("findMatchChange")(function* (resumeVersionId, jobId) {
        const [row] = yield* db.select().from(matches).where(matchKey(resumeVersionId, jobId));
        if (!row) return undefined;
        return yield* Schema.decodeUnknownEffect(matchChangedSchema)({
          profileId: row.profileId,
          resumeVersionId: row.resumeVersionId,
          jobId: row.jobId,
          revision: row.revision,
          assessmentStatus: row.assessmentStatus,
          asOf: row.assessedAsOf,
          summary: yield* summaryOf(row),
          classifiers: row.classifierResults ?? {},
        });
      }, Effect.orDie),
      findMatchedVersionIds: Effect.fn("findMatchedVersionIds")(function* (
        resumeVersionIds,
        jobId,
      ) {
        if (resumeVersionIds.length === 0) return [];
        const rows = yield* db
          .select({ resumeVersionId: matches.resumeVersionId })
          .from(matches)
          .where(
            and(eq(matches.jobId, jobId), inArray(matches.resumeVersionId, [...resumeVersionIds])),
          );
        const matched = new Set<string>(rows.map((row) => row.resumeVersionId));
        return resumeVersionIds.filter((id) => matched.has(id));
      }, Effect.orDie),
      startMatching: Effect.fn("startMatching")(function* (owner) {
        yield* db
          .insert(matches)
          .values({ ...owner, assessmentStatus: "processing" })
          .onConflictDoUpdate({
            target: matchTarget,
            set: { assessmentStatus: "processing", revision: nextMatchRevision },
            setWhere: sql`${assessmentsAbsent} and ${matches.assessmentStatus} <> 'processing'`,
          });
      }, Effect.orDie),
      storeCriterionAssessments: Effect.fn("storeCriterionAssessments")(function* (
        owner,
        assessments,
      ) {
        const stored = {
          assessmentStatus: "ready" as const,
          assessedAsOf: assessments.asOf,
          criterionAssessments: assessments.criterionAssessments,
          ...summaryColumns(assessments.summary),
        };
        yield* db
          .insert(matches)
          .values({ ...owner, ...stored })
          .onConflictDoUpdate({
            target: matchTarget,
            set: { ...stored, revision: nextMatchRevision },
            setWhere: assessmentsAbsent,
          });
      }, Effect.orDie),
      markMatchingFailed: Effect.fn("markMatchingFailed")(function* (owner) {
        yield* db
          .insert(matches)
          .values({ ...owner, assessmentStatus: "failed" })
          .onConflictDoUpdate({
            target: matchTarget,
            set: { assessmentStatus: "failed", revision: nextMatchRevision },
            setWhere: assessmentsAbsent,
          });
      }, Effect.orDie),
      storeClassifierResult: Effect.fn("storeClassifierResult")(function* <
        K extends MatchClassifierId,
      >(owner: MatchOwner, classifier: K, result: NonNullable<MatchClassifierResults[K]>) {
        const stored = sql`coalesce(${matches.classifierResults}, '{}'::jsonb)`;
        const computed = sql`excluded.classifier_results`;
        yield* db
          .insert(matches)
          .values({
            ...owner,
            // Processing until the paired matching settles it: for a ready resume, assessCriterions
            // always ends ready or failed.
            assessmentStatus: "processing",
            classifierResults: { [classifier]: result },
          })
          .onConflictDoUpdate({
            target: matchTarget,
            // jsonb `||` keeps the right operand's keys: a stored result wins.
            set: { classifierResults: sql`${computed} || ${stored}`, revision: nextMatchRevision },
          });
      }, Effect.orDie),
      recordImport: Effect.fn("recordImport")(function* (profileId, jobId) {
        yield* db.insert(importLog).values({ profileId, jobId }).onConflictDoNothing();
      }, Effect.orDie),
      hasImportedJob: Effect.fn("hasImportedJob")(function* (profileId, jobId) {
        const rows = yield* db
          .select({ jobId: importLog.jobId })
          .from(importLog)
          .where(and(eq(importLog.profileId, profileId), eq(importLog.jobId, jobId)));
        return rows.length > 0;
      }, Effect.orDie),
      listImporters: Effect.fn("listImporters")(function* (jobId, afterProfileId, limit) {
        const rows = yield* db
          .select({ profileId: importLog.profileId })
          .from(importLog)
          .where(
            and(
              eq(importLog.jobId, jobId),
              afterProfileId === null ? undefined : gt(importLog.profileId, afterProfileId),
            ),
          )
          .orderBy(asc(importLog.profileId))
          .limit(limit);
        return yield* Effect.forEach(rows, (row) =>
          Schema.decodeUnknownEffect(profileIdSchema)(row.profileId),
        );
      }, Effect.orDie),
      listImportedStructuredJobIds: Effect.fn("listImportedStructuredJobIds")(function* (
        profileId,
        afterJobId,
        limit,
        targetJobId,
      ) {
        const rows = yield* db
          .select({ jobId: importLog.jobId })
          .from(importLog)
          .innerJoin(jobAnalyses, eq(jobAnalyses.jobId, importLog.jobId))
          .where(
            and(
              eq(importLog.profileId, profileId),
              targetJobId === null ? undefined : eq(importLog.jobId, targetJobId),
              isNotNull(jobAnalyses.structured),
              afterJobId === null ? undefined : gt(importLog.jobId, afterJobId),
            ),
          )
          .orderBy(asc(importLog.jobId))
          .limit(limit);
        return yield* Effect.forEach(rows, (row) =>
          Schema.decodeUnknownEffect(jobIdSchema)(row.jobId),
        );
      }, Effect.orDie),
    });
  }),
);

const analysisColumns = {
  jobId: jobAnalyses.jobId,
  revision: jobAnalyses.revision,
  structured: jobAnalyses.structured,
  classifiers: jobAnalyses.classifierResults,
};

/** The summary columns of stored criterion assessments; NULL while none are stored. */
const summaryColumns = (summary: MatchSummary) => ({
  requiredMet: summary.required.met,
  requiredNotMet: summary.required.not_met,
  requiredUnknown: summary.required.unknown,
  preferredMet: summary.preferred.met,
  preferredNotMet: summary.preferred.not_met,
  preferredUnknown: summary.preferred.unknown,
});

/** Every summary column is set exactly when criterion assessments are stored. */
const summaryOf = (row: {
  requiredMet: number | null;
  requiredNotMet: number | null;
  requiredUnknown: number | null;
  preferredMet: number | null;
  preferredNotMet: number | null;
  preferredUnknown: number | null;
}): Effect.Effect<MatchSummary | null> => {
  const counts = [
    row.requiredMet,
    row.requiredNotMet,
    row.requiredUnknown,
    row.preferredMet,
    row.preferredNotMet,
    row.preferredUnknown,
  ];
  if (counts.every((count) => count === null)) return Effect.succeed(null);
  const [rm, rn, ru, pm, pn, pu] = counts;
  if (rm == null || rn == null || ru == null || pm == null || pn == null || pu == null) {
    return Effect.die(new Error("Stored match has a partial summary"));
  }
  return Effect.succeed({
    required: { met: rm, not_met: rn, unknown: ru },
    preferred: { met: pm, not_met: pn, unknown: pu },
  });
};

// Stored data is decoded with its owners' schemas; bad stored data is a defect.
const decodeAnalysis = (row: unknown) =>
  Schema.decodeUnknownEffect(jobAnalysisSchema)(row).pipe(Effect.orDie);
const decodeCriterionAssessments = (value: unknown) =>
  Schema.decodeUnknownEffect(Schema.Array(criterionAssessmentSchema))(value).pipe(Effect.orDie);
