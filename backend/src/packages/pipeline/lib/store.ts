/**
 * Persistence of pipeline's tables: `job_analyses`, `resume_analyses`, `matches`, `import_log`,
 * `imports` and `import_pages`. Database failures are defects.
 */
export * as PipelineStore from "./store";

import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, ne, type SQL, sql } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";

import type {
  JobClassifierId,
  JobClassifierResults,
  MatchClassifierId,
  MatchClassifierResults,
} from "#packages/classify/schema";
import { Database, isDatabaseError } from "#packages/db/service";
import {
  type CriterionAssessment,
  criterionAssessmentSchema,
} from "#packages/matching-core/schema";
import type { PageKind } from "#packages/postings/schema";
import { type ProfileId, profileIdSchema, type ResumeVersionId } from "#packages/profile/schema";
import { type JobId, jobIdSchema, type StructuredJob } from "#packages/structured-job/schema";
import type { StructuredResume } from "#packages/structured-resume/schema";

import type { newImportPageSchema, pageAttemptSchema, queuedPageSchema } from "../restate";
import {
  type AssessmentStatus,
  type ImportId,
  importPageSchema,
  type ImportSummary,
  importSummarySchema,
  type JobAnalysis,
  jobAnalysisSchema,
  type ListImportPagesOutput,
  type MatchChanged,
  matchChangedSchema,
  type MatchSummary,
  type PageOutcome,
  pageOutcomeSchema,
  type ResumeAnalysis,
  resumeAnalysisSchema,
} from "../schema";
import { importLog, importPages, imports, jobAnalyses, matches, resumeAnalyses } from "./tables";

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

/** A page to add to an import: its key, URL and kind. */
export type NewImportPage = typeof newImportPageSchema.Type;

/** An import page at one attempt: what a visit is sent for, and what it may settle. */
export type PageAttempt = typeof pageAttemptSchema.Type;

/** A queued import page a visit is for: its URL and kind, and its import's owner. */
export type QueuedPage = typeof queuedPageSchema.Type;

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

  // ---- imports (every write to a page is guarded by its status and attempt)
  /**
   * Creates the import with its seeds as queued pages, in one transaction, unless the import
   * exists: the first submission's seeds win.
   */
  readonly createImport: (
    importId: ImportId,
    profileId: ProfileId,
    seeds: ReadonlyArray<NewImportPage>,
  ) => Effect.Effect<void>;
  /** The import's owner; undefined when the import is absent. */
  readonly findImportOwner: (importId: ImportId) => Effect.Effect<ProfileId | undefined>;
  /** The import's queued pages found on `parentKey` (null: its seeds), in discovery order. */
  readonly listQueuedPages: (
    importId: ImportId,
    parentKey: string | null,
  ) => Effect.Effect<ReadonlyArray<PageAttempt>>;
  /** The page while it is queued at the attempt; undefined otherwise. */
  readonly findQueuedPage: (
    importId: ImportId,
    page: PageAttempt,
  ) => Effect.Effect<QueuedPage | undefined>;
  /**
   * While the index page is queued at the attempt, in one transaction: adds its links not yet in
   * the import as its queued children (the first discoverer wins) and settles it done with its
   * links found. Otherwise does nothing, so a stopped page adds no links.
   */
  readonly settleIndexPage: (
    importId: ImportId,
    page: PageAttempt,
    links: ReadonlyArray<NewImportPage>,
  ) => Effect.Effect<void>;
  /**
   * While the job page is queued at the attempt, in one transaction: records the profile's import
   * of the job (`page_key`) in the import log and settles the page done, new when this insert
   * recorded it. Returns the page's stored `is_new` when it is done at the attempt, by this call or
   * an earlier one; undefined otherwise (stopped, or retried since).
   */
  readonly settleJobPage: (
    importId: ImportId,
    page: PageAttempt,
    profileId: ProfileId,
  ) => Effect.Effect<boolean | undefined>;
  /** Marks the page failed with a safe message while it is queued at the attempt. */
  readonly failPage: (importId: ImportId, page: PageAttempt, error: string) => Effect.Effect<void>;
  /** The import's failed pages that a visit can retry (not submitted postings), in discovery order. */
  readonly listFailedPages: (importId: ImportId) => Effect.Effect<ReadonlyArray<PageAttempt>>;
  /** Queues each page again at its next attempt while it is still failed at the given one. */
  readonly requeuePages: (
    importId: ImportId,
    pages: ReadonlyArray<PageAttempt>,
  ) => Effect.Effect<void>;
  /**
   * Marks the import's queued pages failed "Import stopped". Serialized with index and job page
   * settles, so no page is added or settled done after it.
   */
  readonly stopImport: (importId: ImportId) => Effect.Effect<void>;
  /** The profile's `limit` newest imports, newest first, with status and counts derived. */
  readonly listImports: (
    profileId: ProfileId,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<ImportSummary>>;
  /**
   * Up to `limit` of the pages found from the seed (the seed first), in discovery order after
   * `cursor`; `next` is the last one's position while more follow.
   */
  readonly listImportPages: (
    importId: ImportId,
    seedKey: string,
    cursor: number | undefined,
    limit: number,
  ) => Effect.Effect<ListImportPagesOutput>;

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
      createImport: Effect.fn("createImport")(function* (importId, profileId, seeds) {
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const created = yield* tx
                .insert(imports)
                .values({ id: importId, profileId })
                .onConflictDoNothing()
                .returning({ id: imports.id });
              if (created.length === 0 || seeds.length === 0) return;
              yield* tx
                .insert(importPages)
                .values(
                  seeds.map(({ key, url, kind }) => ({
                    importId,
                    pageKey: key,
                    url: url.href,
                    kind,
                    seedKey: key,
                  })),
                )
                .onConflictDoNothing();
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }, Effect.orDie),
      findImportOwner: Effect.fn("findImportOwner")(function* (importId) {
        const [row] = yield* db
          .select({ profileId: imports.profileId })
          .from(imports)
          .where(eq(imports.id, importId));
        return row && (yield* Schema.decodeUnknownEffect(profileIdSchema)(row.profileId));
      }, Effect.orDie),
      listQueuedPages: Effect.fn("listQueuedPages")(function* (importId, parentKey) {
        return yield* db
          .select(pageAttemptColumns)
          .from(importPages)
          .where(
            and(
              eq(importPages.importId, importId),
              parentKey === null
                ? isNull(importPages.parentKey)
                : eq(importPages.parentKey, parentKey),
              eq(importPages.status, "queued"),
            ),
          )
          .orderBy(asc(importPages.seq));
      }, Effect.orDie),
      findQueuedPage: Effect.fn("findQueuedPage")(function* (importId, page) {
        const [row] = yield* db
          .select({ url: importPages.url, kind: importPages.kind, profileId: imports.profileId })
          .from(importPages)
          .innerJoin(imports, eq(imports.id, importPages.importId))
          .where(queuedAt(importId, page));
        if (!row) return undefined;
        return {
          url: new URL(row.url),
          kind: row.kind,
          profileId: yield* Schema.decodeUnknownEffect(profileIdSchema)(row.profileId),
        };
      }, Effect.orDie),
      settleIndexPage: Effect.fn("settleIndexPage")(function* (importId, page, links) {
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const [parent] = yield* lockQueuedPage(tx, importId, page);
              if (!parent) return;
              if (links.length > 0) {
                yield* tx
                  .insert(importPages)
                  .values(
                    // In key order, so settles sharing links lock their rows in the same order.
                    [...links].sort(byKey).map(({ key, url, kind }) => ({
                      importId,
                      pageKey: key,
                      url: url.href,
                      kind,
                      seedKey: parent.seedKey,
                      parentKey: page.pageKey,
                    })),
                  )
                  .onConflictDoNothing();
              }
              yield* tx
                .update(importPages)
                .set({ status: "done", linksFound: links.length, error: null })
                .where(queuedAt(importId, page));
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }, Effect.orDie),
      settleJobPage: Effect.fn("settleJobPage")(function* (importId, page, profileId) {
        return yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const [queued] = yield* lockQueuedPage(tx, importId, page);
              if (queued) {
                const recorded = yield* tx
                  .insert(importLog)
                  .values({ profileId, jobId: page.pageKey })
                  .onConflictDoNothing()
                  .returning({ jobId: importLog.jobId });
                yield* tx
                  .update(importPages)
                  .set({ status: "done", isNew: recorded.length > 0, error: null })
                  .where(queuedAt(importId, page));
              }
              const [settled] = yield* tx
                .select({ isNew: importPages.isNew })
                .from(importPages)
                .where(
                  and(
                    pageKeyOf(importId, page.pageKey),
                    eq(importPages.attempt, page.attempt),
                    eq(importPages.status, "done"),
                  ),
                );
              return settled?.isNew ?? undefined;
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }, Effect.orDie),
      failPage: Effect.fn("failPage")(function* (importId, page, error) {
        yield* db
          .update(importPages)
          .set({ status: "failed", error })
          .where(queuedAt(importId, page));
      }, Effect.orDie),
      listFailedPages: Effect.fn("listFailedPages")(function* (importId) {
        return yield* db
          .select(pageAttemptColumns)
          .from(importPages)
          .where(
            and(
              eq(importPages.importId, importId),
              eq(importPages.status, "failed"),
              // A submitted posting is never visited: its content is not kept to retry with.
              ne(importPages.kind, "posting"),
            ),
          )
          .orderBy(asc(importPages.seq));
      }, Effect.orDie),
      requeuePages: Effect.fn("requeuePages")(function* (importId, pages) {
        if (pages.length === 0) return;
        yield* db
          .update(importPages)
          .set({
            status: "queued",
            attempt: sql`${importPages.attempt} + 1`,
            isNew: null,
            linksFound: null,
            error: null,
          })
          .where(
            and(
              eq(importPages.importId, importId),
              eq(importPages.status, "failed"),
              sql`(${importPages.pageKey}, ${importPages.attempt}) in (${sql.join(
                pages.map(({ pageKey, attempt }) => sql`(${pageKey}, ${attempt}::int)`),
                sql`, `,
              )})`,
            ),
          );
      }, Effect.orDie),
      stopImport: Effect.fn("stopImport")(function* (importId) {
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              // Waits for running settles, which share-lock the import; its UPDATE then sees
              // every page they added.
              yield* tx
                .select({ id: imports.id })
                .from(imports)
                .where(eq(imports.id, importId))
                .for("update");
              yield* tx
                .update(importPages)
                .set({ status: "failed", error: importStoppedMessage })
                .where(and(eq(importPages.importId, importId), eq(importPages.status, "queued")));
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }, Effect.orDie),
      listImports: Effect.fn("listImports")(function* (profileId, limit) {
        const listed = yield* db
          .select({ id: imports.id, createdAt: imports.createdAt })
          .from(imports)
          .where(eq(imports.profileId, profileId))
          .orderBy(desc(imports.createdAt), desc(imports.id))
          .limit(limit);
        if (listed.length === 0) return [];
        const importIds = listed.map(({ id }) => id);
        const tallies = yield* db
          .select({
            importId: importPages.importId,
            seedKey: importPages.seedKey,
            status: importPages.status,
            kind: importPages.kind,
            isNew: importPages.isNew,
            count: sql<number>`count(*)::int`,
          })
          .from(importPages)
          .where(inArray(importPages.importId, importIds))
          .groupBy(
            importPages.importId,
            importPages.seedKey,
            importPages.status,
            importPages.kind,
            importPages.isNew,
          );
        const seedRows = yield* db
          .select(pageColumns)
          .from(importPages)
          .where(and(inArray(importPages.importId, importIds), isNull(importPages.parentKey)))
          .orderBy(asc(importPages.seq));
        const linksAdded = yield* countChildren(importIds, seedRows);
        const countsOf = (importId: string, seedKey?: string) => {
          const counts = emptyCounts();
          for (const tally of tallies) {
            if (tally.importId !== importId) continue;
            if (seedKey !== undefined && tally.seedKey !== seedKey) continue;
            counts[outcomeOf(tally)] += tally.count;
          }
          return counts;
        };
        return yield* Effect.forEach(listed, ({ id, createdAt }) =>
          Effect.gen(function* () {
            const counts = countsOf(id);
            const seeds = seedRows.filter((row) => row.importId === id);
            return yield* Schema.decodeUnknownEffect(importSummarySchema)({
              importId: id,
              createdAt: createdAt.toISOString(),
              status: counts.queued > 0 ? "running" : "finished",
              counts,
              seeds: seeds.map((row) => ({
                page: pageOf(row, linksAdded),
                counts: countsOf(id, row.pageKey),
              })),
            });
          }),
        );
      }, Effect.orDie),
      listImportPages: Effect.fn("listImportPages")(function* (importId, seedKey, cursor, limit) {
        const rows = yield* db
          .select(pageColumns)
          .from(importPages)
          .where(
            and(
              eq(importPages.importId, importId),
              eq(importPages.seedKey, seedKey),
              cursor === undefined ? undefined : gt(importPages.seq, cursor),
            ),
          )
          .orderBy(asc(importPages.seq))
          .limit(limit + 1);
        const items = rows.slice(0, limit);
        const linksAdded = yield* countChildren([importId], items);
        return {
          items: yield* Effect.forEach(items, (row) =>
            Schema.decodeUnknownEffect(importPageSchema)(pageOf(row, linksAdded)),
          ),
          next: rows.length > limit ? (items.at(-1)?.seq ?? null) : null,
        };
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

    /** Children per index page, keyed by `importId` and page key, for the given pages. */
    function countChildren(
      importIds: ReadonlyArray<string>,
      parents: ReadonlyArray<{ pageKey: string; kind: PageKind }>,
    ) {
      const parentKeys = parents.filter(({ kind }) => kind === "index").map((row) => row.pageKey);
      if (parentKeys.length === 0) return Effect.succeed(new Map<string, number>());
      return db
        .select({
          importId: importPages.importId,
          parentKey: importPages.parentKey,
          count: sql<number>`count(*)::int`,
        })
        .from(importPages)
        .where(
          and(
            inArray(importPages.importId, [...importIds]),
            inArray(importPages.parentKey, parentKeys),
          ),
        )
        .groupBy(importPages.importId, importPages.parentKey)
        .pipe(
          Effect.map(
            (rows) =>
              new Map(rows.map((row) => [childKey(row.importId, row.parentKey ?? ""), row.count])),
          ),
        );
    }
  }),
);

/** The import page at `pageKey`. */
const pageKeyOf = (importId: ImportId, pageKey: string) =>
  and(eq(importPages.importId, importId), eq(importPages.pageKey, pageKey));

/** The page, while it is queued at the attempt. */
const queuedAt = (importId: ImportId, page: PageAttempt) =>
  and(
    pageKeyOf(importId, page.pageKey),
    eq(importPages.status, "queued"),
    eq(importPages.attempt, page.attempt),
  );

/** The safe message of a page failed by a stop or a cancelled visit. */
export const importStoppedMessage = "Import stopped";

/**
 * In a settle's transaction: share-locks the import (so a concurrent `stopImport` waits for the
 * settle), then locks the page while it is queued at the attempt; returns it, or nothing.
 */
const lockQueuedPage = (
  tx: Parameters<Parameters<Database.Interface["transaction"]>[0]>[0],
  importId: ImportId,
  page: PageAttempt,
) =>
  Effect.andThen(
    tx.select({ id: imports.id }).from(imports).where(eq(imports.id, importId)).for("share"),
    tx
      .select({ seedKey: importPages.seedKey })
      .from(importPages)
      .where(queuedAt(importId, page))
      .for("update"),
  );

const pageAttemptColumns = { pageKey: importPages.pageKey, attempt: importPages.attempt };

const pageColumns = {
  importId: importPages.importId,
  pageKey: importPages.pageKey,
  url: importPages.url,
  kind: importPages.kind,
  seedKey: importPages.seedKey,
  seq: importPages.seq,
  status: importPages.status,
  isNew: importPages.isNew,
  linksFound: importPages.linksFound,
  error: importPages.error,
};

type PageRow = Pick<
  typeof importPages.$inferSelect,
  "importId" | "pageKey" | "url" | "kind" | "seedKey" | "status" | "isNew" | "linksFound" | "error"
>;

const byKey = (a: { key: string }, b: { key: string }) =>
  a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

const childKey = (importId: string, pageKey: string) => JSON.stringify([importId, pageKey]);

/** A stored page as the API shows it, before decoding; a done index page's links added counted. */
function pageOf(row: PageRow, linksAdded: ReadonlyMap<string, number>) {
  const base = { key: row.pageKey, url: row.url, seedKey: row.seedKey, kind: row.kind };
  switch (row.status) {
    case "queued":
      return { ...base, status: row.status };
    case "failed":
      return { ...base, status: row.status, error: row.error };
    case "done":
      return row.kind !== "index"
        ? { ...base, status: row.status, jobId: row.pageKey, isNew: row.isNew }
        : {
            ...base,
            status: row.status,
            linksFound: row.linksFound,
            linksAdded: linksAdded.get(childKey(row.importId, row.pageKey)) ?? 0,
          };
  }
}

/** Counts with every outcome at zero. */
const emptyCounts = (): Record<PageOutcome, number> =>
  Object.fromEntries(pageOutcomeSchema.literals.map((outcome) => [outcome, 0])) as Record<
    PageOutcome,
    number
  >;

/** A page's outcome, from its status, kind and `is_new`. */
const outcomeOf = (row: Pick<PageRow, "status" | "kind" | "isNew">): PageOutcome =>
  row.status !== "done"
    ? row.status
    : row.kind === "index"
      ? "indexDone"
      : row.isNew
        ? "jobNew"
        : "jobAlreadyImported";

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
