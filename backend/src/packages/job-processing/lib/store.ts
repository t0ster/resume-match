export * as JobProcessingStore from "./store";

import { and, eq, sql } from "drizzle-orm";
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { Context, Effect, Layer, Schema } from "effect";

import type { MatchClassifierId, MatchClassifierResults } from "#packages/classify/schema";
import { profileJobs, resumeVersionJobs, resumeVersions, resumes } from "#packages/db/schema";
import { Database } from "#packages/db/service";
import {
  type CriterionAssessment,
  criterionAssessmentSchema,
} from "#packages/matching-core/schema";
import type { ResumeVersionId } from "#packages/profile/schema";
import type { JobId } from "#packages/structured-job/schema";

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

/** Persistence of matches and the job list entries they add; computation and durable orchestration stay with callers. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-processing/JobProcessingStore",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;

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
const decodeCriterionAssessments = (value: unknown) =>
  Schema.decodeUnknownEffect(Schema.Array(criterionAssessmentSchema))(value).pipe(Effect.orDie);
