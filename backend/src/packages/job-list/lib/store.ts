/**
 * Persistence of job-list's tables: jobs (posting facts and job classifiers), entries,
 * match_list_items, labels, entry_labels and artifacts.
 */
export * as JobListStore from "./store";

import { createHash } from "node:crypto";

import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import {
  type JobClassifierResults,
  jobClassifierResultsSchema,
  type MatchClassifierResults,
  matchClassifierIdSchema,
} from "#packages/classify/schema";
import { Database, isDatabaseError } from "#packages/db/service";
import { jobSourceSchema } from "#packages/job-scraper/schema";
import type {
  AssessmentStatus,
  JobAnalysisChanged,
  JobImported,
  MatchChanged,
  MatchSummary,
} from "#packages/pipeline/schema";
import { type PostingFacts, postingFactsSchema } from "#packages/postings/schema";
import {
  type ProfileId,
  profileIdSchema,
  type ResumeId,
  type ResumeVersionId,
  resumeVersionIdSchema,
} from "#packages/profile/schema";
import type { Profile } from "#packages/profile/service";
import { candidateCountriesFor, type JobId, jobIdSchema } from "#packages/structured-job/schema";

import {
  type Artifact,
  ArtifactAlreadyExists,
  type ArtifactContent,
  type ArtifactId,
  ArtifactNotFound,
  artifactSchema,
  compareArtifacts,
  type CreateArtifactInput,
  type UpdateArtifactInput,
  type DeleteJobsInput,
  type DeleteJobsOutput,
  type EmptyTrashInput,
  InvalidCursor,
  type JobListCounts,
  type JobListCursor,
  jobListCursorSchema,
  type JobListFolder,
  type JobListSort,
  type ListJobEntriesInput,
  JobNotApplied,
  JobNotInJobList,
  type EntryMatch,
  type Label,
  LabelAlreadyExists,
  LabelNotFound,
  labelSchema,
  type SetAppliedResumeVersionInput,
  type SetAppliedResumeVersionOutput,
  type SetJobLabelInput,
  type SetJobLabelOutput,
  type SetJobSeenInput,
  type SetJobSeenOutput,
  type SetJobStageInput,
  type SetJobStageOutput,
  type SetJobStarredInput,
  type SetJobStarredOutput,
  type SetJobArchivedInput,
  type SetJobArchivedOutput,
  type SetJobTrashedInput,
  type SetJobTrashedOutput,
  type Stage,
  type StageAt,
  stageSchema,
} from "../schema";
import { artifacts, entries, entryLabels, jobs, labels, matchListItems } from "./tables";

/** A profile's job list entry: its triage fields, without job facts. */
export interface StoredJobEntry {
  jobId: JobId;
  seenAt: DateTime.Utc | null;
  stage: Stage | null;
  stageChangedAt: DateTime.Utc | null;
  archivedAt: DateTime.Utc | null;
  trashedAt: DateTime.Utc | null;
  starredAt: DateTime.Utc | null;
  stageAt: StageAt;
  appliedResumeVersionId: ResumeVersionId | null;
}

/** A stored match as the job list shows it: assessment status, summary and classifier results. */
export interface StoredMatchSummary {
  jobId: JobId;
  resumeVersionId: ResumeVersionId;
  assessmentStatus: AssessmentStatus | null;
  asOf: string | null;
  summary: EntryMatch["summary"];
  classifiers: MatchClassifierResults;
}

/** A version whose matches are read, limited by its matching scope. */
type ScopedVersion = Pick<Profile.StoredResumeVersion, "resumeVersionId" | "matchingScope">;

/**
 * Which job list page to read. Every job is listed; `scope` (undefined: all `versions`) selects
 * the versions that score and sort it. `matching`: still matched, so counted by the matching
 * counters; the others' matches are kept but no longer grow.
 */
export interface JobListPageQuery extends Pick<
  ListJobEntriesInput,
  | "folder"
  | "sort"
  | "resumeId"
  | "query"
  | "posted"
  | "sources"
  | "countries"
  | "locationTypes"
  | "cursor"
  | "limit"
  | "counts"
> {
  versions: ReadonlyArray<ScopedVersion & { resumeId: ResumeId; matching: boolean }>;
  scope: ReadonlyArray<ResumeVersionId> | undefined;
}

/** One listed job: triage, list facts, labels, artifact count and the versions' matches. */
export interface StoredListedJob extends StoredJobEntry {
  posting: PostingFacts;
  jobClassifiers: JobClassifierResults;
  labelIds: ReadonlyArray<Label["id"]>;
  artifactCount: number;
  matches: ReadonlyArray<StoredMatchSummary>;
}

export interface StoredJobListPage {
  items: ReadonlyArray<StoredListedJob>;
  next: JobListCursor | null;
  total: number | null;
  counts: JobListCounts | null;
}

/**
 * Persistence of job-list's tables; callers read profiles, resumes, postings and matches from
 * their owners. Database failures are defects; methods fail only with the domain errors in
 * `../schema`.
 */
export interface Interface {
  /**
   * Stores the posting's list facts, unless the stored copy has the same or a higher posting
   * revision, so repeated and out-of-order events never regress it; job classifiers are untouched.
   */
  readonly saveJobPosting: (event: JobImported) => Effect.Effect<void>;
  /**
   * Adds the job to the profile's job list unless an entry exists; never changes an existing
   * entry, so triage, trash and deletion are kept.
   */
  readonly saveEntry: (profileId: ProfileId, jobId: JobId) => Effect.Effect<void>;
  /**
   * Stores the job classifier results, unless the stored copy has the same or a higher analysis
   * revision; posting columns are untouched.
   */
  readonly saveJobClassifiers: (event: JobAnalysisChanged) => Effect.Effect<void>;
  /** Stores the match's list facts, unless the stored copy has the same or a higher revision. */
  readonly saveMatchListItem: (event: MatchChanged) => Effect.Effect<void>;
  /** The job copy's job classifier results; empty while none are copied. */
  readonly findJobClassifiers: (jobId: JobId) => Effect.Effect<JobClassifierResults>;
  /** Lists only this profile's labels, oldest first. */
  readonly listLabels: (profileId: ProfileId) => Effect.Effect<ReadonlyArray<Label>>;
  /** Creates a label under the profile; a replay with the same content returns the existing label. */
  readonly createLabel: (
    profileId: ProfileId,
    label: Label,
  ) => Effect.Effect<Label, LabelAlreadyExists>;
  /**
   * The profile's non-deleted job list entry for the job with its label IDs, oldest added first;
   * undefined when absent.
   */
  readonly findJobEntry: (
    profileId: ProfileId,
    jobId: JobId,
  ) => Effect.Effect<(StoredJobEntry & { labelIds: ReadonlyArray<Label["id"]> }) | undefined>;
  /**
   * From one repeatable-read snapshot: a page of the profile's listed jobs (non-deleted entries
   * with a job copy), the page's total on first pages and, when requested, its counts.
   */
  readonly findJobListPage: (
    profileId: ProfileId,
    page: JobListPageQuery,
  ) => Effect.Effect<StoredJobListPage, InvalidCursor>;
  /** The copied matches of `resumeVersionIds` against `jobIds`; empty when either is empty. */
  readonly findMatches: (
    versions: ReadonlyArray<ScopedVersion>,
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<StoredMatchSummary>>;
  /** Atomically edits one owned label on locked profile jobs; repeats retain membership timestamps. */
  readonly saveJobLabel: (
    profileId: ProfileId,
    input: SetJobLabelInput,
  ) => Effect.Effect<SetJobLabelOutput, JobNotInJobList | LabelNotFound>;
  /** Sets only seen state on locked entries, preserving an existing seen time. */
  readonly saveJobSeen: (
    profileId: ProfileId,
    input: SetJobSeenInput,
  ) => Effect.Effect<SetJobSeenOutput, JobNotInJobList>;
  /**
   * Every call unarchives; a stage transition also changes its time and seen state. Applied with a
   * version records it on every job.
   */
  readonly saveJobStage: (
    profileId: ProfileId,
    input: SetJobStageInput,
  ) => Effect.Effect<SetJobStageOutput, JobNotInJobList>;
  /** Sets only star state, retaining the first time while the star remains set. */
  readonly saveJobStarred: (
    profileId: ProfileId,
    input: SetJobStarredInput,
  ) => Effect.Effect<SetJobStarredOutput, JobNotInJobList>;
  /** Archiving and unarchiving also mark seen, without replacing timestamps already present. */
  readonly saveJobArchived: (
    profileId: ProfileId,
    input: SetJobArchivedInput,
  ) => Effect.Effect<SetJobArchivedOutput, JobNotInJobList>;
  /** Moving to trash and restoring also mark seen, without replacing timestamps already present. */
  readonly saveJobTrashed: (
    profileId: ProfileId,
    input: SetJobTrashedInput,
  ) => Effect.Effect<SetJobTrashedOutput, JobNotInJobList>;
  /**
   * Marks the profile's trashed entries deleted, all of them or only `jobIds`; entries outside the
   * trash or already deleted are ignored. Returns the newly deleted jobs.
   */
  readonly deleteTrashedJobs: (
    profileId: ProfileId,
    input: Pick<DeleteJobsInput, "jobIds"> | Pick<EmptyTrashInput, never>,
  ) => Effect.Effect<DeleteJobsOutput>;
  /**
   * Of `jobIds`, those whose entry in the profile's job list is deleted, trashed or archived:
   * excluded from its matching. Jobs without an entry are not excluded.
   */
  readonly findExcludedJobIds: (
    profileId: ProfileId,
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<JobId>>;
  /** Of `profileIds`, those whose job list entry for the job is deleted, trashed or archived. */
  readonly findExcludedProfileIds: (
    jobId: JobId,
    profileIds: ReadonlyArray<ProfileId>,
  ) => Effect.Effect<ReadonlyArray<ProfileId>>;
  /** Records one applied job's resume version, or clears it, changing nothing else. */
  readonly saveAppliedResumeVersion: (
    profileId: ProfileId,
    input: SetAppliedResumeVersionInput,
  ) => Effect.Effect<SetAppliedResumeVersionOutput, JobNotInJobList | JobNotApplied>;
  /** The profile's artifacts on the job, in `compareArtifacts` order; empty without any. */
  readonly findArtifacts: (
    profileId: ProfileId,
    jobId: JobId,
  ) => Effect.Effect<ReadonlyArray<Artifact>>;
  /**
   * Adds an artifact to the profile's non-deleted entry, which stays locked meanwhile; a repeat
   * with the same job and content returns the stored artifact.
   */
  readonly createArtifact: (
    profileId: ProfileId,
    input: CreateArtifactInput,
  ) => Effect.Effect<Artifact, JobNotInJobList | ArtifactAlreadyExists>;
  /**
   * Replaces the content of the profile's artifact on a non-deleted entry; changes `updated_at`
   * only when content changed.
   */
  readonly updateArtifact: (
    profileId: ProfileId,
    input: UpdateArtifactInput,
  ) => Effect.Effect<Artifact, ArtifactNotFound>;
  /**
   * Deletes the profile's artifact on a non-deleted entry for good; absent ones, and those of
   * deleted entries, are ignored.
   */
  readonly deleteArtifact: (profileId: ProfileId, id: ArtifactId) => Effect.Effect<void>;
}

/** Job-list persistence; transactions and SQL representations stay in this file. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-list/JobListStore",
) {}

/** The store backed by the database. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;

    const labelColumns = {
      id: labels.id,
      name: labels.name,
      color: labels.color,
    };

    type JobActionTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

    /**
     * Lock the user's job list entries before writing. Stable lock order prevents overlapping bulk
     * requests from deadlocking.
     */
    function withJobEntries<T, E>(
      profileId: ProfileId,
      input: Pick<SetJobSeenInput, "jobIds">,
      save: (
        tx: JobActionTransaction,
        selected: ReturnType<typeof entriesOf>,
        profileId: ProfileId,
      ) => Effect.Effect<T, E>,
    ) {
      const jobIds = [...new Set(input.jobIds)];
      return db
        .transaction((tx) =>
          Effect.gen(function* () {
            const selected = entriesOf(profileId, jobIds);
            const locked = yield* tx
              .select({ jobId: entries.jobId })
              .from(entries)
              .where(selected)
              .orderBy(asc(entries.jobId))
              .for("update");
            if (locked.length !== jobIds.length) return yield* new JobNotInJobList();
            return yield* save(tx, selected, profileId);
          }),
        )
        .pipe(Effect.catchIf(isDatabaseError, Effect.die));
    }

    /** The profile's job list entries for these jobs; deleted entries are not in the list. */
    function entriesOf(profileId: ProfileId, jobIds: ReadonlyArray<JobId>) {
      return and(
        eq(entries.profileId, profileId),
        inArray(entries.jobId, jobIds),
        isNull(entries.deletedAt),
      );
    }

    /** Each stage's last-set time column, keyed by its `entries` field. */
    const stageAtColumns = {
      appliedAt: entries.appliedAt,
      interviewingAt: entries.interviewingAt,
      offerAt: entries.offerAt,
      acceptedAt: entries.acceptedAt,
      rejectedAt: entries.rejectedAt,
      withdrawnAt: entries.withdrawnAt,
    } satisfies { [S in Stage as `${S}At`]: unknown };
    type StageAtRow = { [K in keyof typeof stageAtColumns]: Date | null };
    function decodeStageAt(row: StageAtRow): StageAt {
      return {
        applied: nullableDateTime(row.appliedAt),
        interviewing: nullableDateTime(row.interviewingAt),
        offer: nullableDateTime(row.offerAt),
        accepted: nullableDateTime(row.acceptedAt),
        rejected: nullableDateTime(row.rejectedAt),
        withdrawn: nullableDateTime(row.withdrawnAt),
      };
    }
    /** `set` values moving to `stage`: its time becomes now when the stage changes. */
    function stageAtUpdate(stage: Stage | null, changed: SQL) {
      if (stage === null) return {};
      const column = stageAtColumns[`${stage}At`];
      return { [`${stage}At`]: sql`case when ${changed} then now() else ${column} end` };
    }

    const entryColumns = {
      jobId: entries.jobId,
      seenAt: entries.seenAt,
      stage: entries.stage,
      stageChangedAt: entries.stageChangedAt,
      archivedAt: entries.archivedAt,
      trashedAt: entries.trashedAt,
      starredAt: entries.starredAt,
      ...stageAtColumns,
      appliedResumeVersionId: entries.appliedResumeVersionId,
    };
    const decodeEntry = Effect.fnUntraced(function* (
      row: StageAtRow & {
        jobId: string;
        seenAt: Date | null;
        stage: Stage | null;
        stageChangedAt: Date | null;
        archivedAt: Date | null;
        trashedAt: Date | null;
        starredAt: Date | null;
        appliedResumeVersionId: string | null;
      },
    ) {
      return {
        jobId: yield* decodeJobId(row.jobId),
        seenAt: nullableDateTime(row.seenAt),
        stage: row.stage,
        stageChangedAt: nullableDateTime(row.stageChangedAt),
        archivedAt: nullableDateTime(row.archivedAt),
        trashedAt: nullableDateTime(row.trashedAt),
        starredAt: nullableDateTime(row.starredAt),
        stageAt: decodeStageAt(row),
        appliedResumeVersionId: yield* decodeNullableResumeVersionId(row.appliedResumeVersionId),
      };
    });

    type Reader = Pick<typeof db, "select">;

    /** Each job's label IDs in the profile, oldest added first. */
    const findLabelIds = Effect.fnUntraced(function* (
      reader: Reader,
      profileId: ProfileId,
      jobIds: ReadonlyArray<JobId>,
    ) {
      const byJob = new Map<JobId, Label["id"][]>();
      if (jobIds.length === 0) return byJob;
      const rows = yield* reader
        .select({
          jobId: entryLabels.jobId,
          labelId: entryLabels.labelId,
        })
        .from(entryLabels)
        .innerJoin(labels, eq(labels.id, entryLabels.labelId))
        .where(
          and(
            eq(entryLabels.profileId, profileId),
            inArray(entryLabels.jobId, [...jobIds]),
            eq(labels.profileId, profileId),
          ),
        )
        .orderBy(asc(entryLabels.addedAt), asc(entryLabels.labelId));
      for (const row of rows) {
        const jobId = yield* decodeJobId(row.jobId);
        byJob.set(jobId, [...(byJob.get(jobId) ?? []), yield* decodeLabelId(row.labelId)]);
      }
      return byJob;
    });

    /** Each job's artifact count in the profile; jobs without artifacts are absent. */
    const findArtifactCounts = Effect.fnUntraced(function* (
      reader: Reader,
      profileId: ProfileId,
      jobIds: ReadonlyArray<JobId>,
    ) {
      if (jobIds.length === 0) return new Map<string, number>();
      const rows = yield* reader
        .select({ jobId: artifacts.jobId, n: countInt })
        .from(artifacts)
        .where(and(eq(artifacts.profileId, profileId), inArray(artifacts.jobId, [...jobIds])))
        .groupBy(artifacts.jobId);
      return new Map(rows.map((row) => [row.jobId, row.n]));
    });

    /** The versions' stored matches for the jobs, with their stored summaries. */
    const findMatchSummaries = Effect.fnUntraced(function* (
      reader: Reader,
      versions: ReadonlyArray<ScopedVersion>,
      jobIds: ReadonlyArray<JobId>,
    ) {
      if (versions.length === 0 || jobIds.length === 0) return [];
      const rows = yield* reader
        .select({
          jobId: matchListItems.jobId,
          resumeVersionId: matchListItems.resumeVersionId,
          assessmentStatus: matchListItems.assessmentStatus,
          asOf: matchListItems.assessedAsOf,
          classifiers: matchListItems.classifierResults,
          requiredMet: matchListItems.requiredMet,
          requiredNotMet: matchListItems.requiredNotMet,
          requiredUnknown: matchListItems.requiredUnknown,
          preferredMet: matchListItems.preferredMet,
          preferredNotMet: matchListItems.preferredNotMet,
          preferredUnknown: matchListItems.preferredUnknown,
        })
        .from(matchListItems)
        .where(
          and(
            eligibleMatches(matchListItems, versions),
            inArray(matchListItems.jobId, [...jobIds]),
          ),
        );
      return yield* Effect.forEach(rows, (row) =>
        Effect.gen(function* () {
          return {
            jobId: yield* decodeJobId(row.jobId),
            resumeVersionId: yield* decodeResumeVersionId(row.resumeVersionId),
            assessmentStatus: row.assessmentStatus,
            asOf: row.asOf,
            summary: yield* summaryOf(row),
            classifiers: row.classifiers,
          };
        }),
      );
    });

    return Service.of({
      saveJobPosting: Effect.fn("saveJobPosting")(function* ({ jobId, revision, posting: job }) {
        const posting = {
          postingRevision: revision,
          title: job.title,
          company: job.company,
          url: job.url.href,
          datePosted: DateTime.toDateUtc(job.datePosted),
          lastFetchedAt: DateTime.toDateUtc(job.lastFetchedAt),
          offline: job.offline,
          salary: job.salary,
          employmentType: job.employmentType,
          locationTypes: [...job.locationTypes],
          candidateCountries: [...job.candidateCountries],
        };
        yield* db
          .insert(jobs)
          .values({ jobId, ...posting })
          .onConflictDoUpdate({
            target: jobs.jobId,
            set: posting,
            setWhere: sql`${jobs.postingRevision} is null or excluded.posting_revision > ${jobs.postingRevision}`,
          });
      }, Effect.orDie),
      saveEntry: Effect.fn("saveEntry")(function* (profileId, jobId) {
        yield* db.insert(entries).values({ profileId, jobId }).onConflictDoNothing();
      }, Effect.orDie),
      saveJobClassifiers: Effect.fn("saveJobClassifiers")(function* ({
        jobId,
        revision,
        classifiers,
      }) {
        const analysis = { analysisRevision: revision, jobClassifiers: classifiers };
        yield* db
          .insert(jobs)
          .values({ jobId, ...analysis })
          .onConflictDoUpdate({
            target: jobs.jobId,
            set: analysis,
            setWhere: sql`${jobs.analysisRevision} is null or excluded.analysis_revision > ${jobs.analysisRevision}`,
          });
      }, Effect.orDie),
      saveMatchListItem: Effect.fn("saveMatchListItem")(function* (event) {
        const item = {
          profileId: event.profileId,
          revision: event.revision,
          assessmentStatus: event.assessmentStatus,
          assessedAsOf: event.asOf,
          ...summaryColumns(event.summary),
          classifierResults: event.classifiers,
        };
        yield* db
          .insert(matchListItems)
          .values({ resumeVersionId: event.resumeVersionId, jobId: event.jobId, ...item })
          .onConflictDoUpdate({
            target: [matchListItems.resumeVersionId, matchListItems.jobId],
            set: item,
            setWhere: sql`excluded.revision > ${matchListItems.revision}`,
          });
      }, Effect.orDie),
      findJobClassifiers: Effect.fn("findJobClassifiers")(function* (jobId) {
        const [row] = yield* db
          .select({ jobClassifiers: jobs.jobClassifiers })
          .from(jobs)
          .where(eq(jobs.jobId, jobId));
        return row ? yield* decodeJobClassifiers(row.jobClassifiers) : {};
      }, Effect.orDie),
      listLabels: Effect.fn("listLabels")(function* (profileId) {
        const rows = yield* db
          .select(labelColumns)
          .from(labels)
          .where(eq(labels.profileId, profileId))
          .orderBy(asc(labels.createdAt), asc(labels.id));
        // Cast: storage stores only label colors; the column type is looser.
        return yield* Effect.forEach(rows, (row) =>
          Effect.map(decodeLabelId(row.id), (id): Label => ({
            id,
            name: row.name,
            color: row.color as Label["color"],
          })),
        );
      }, Effect.orDie),
      createLabel: Effect.fn("createLabel")(function* (profileId, label) {
        const [inserted] = yield* db
          .insert(labels)
          .values({ profileId, ...label })
          .onConflictDoNothing({ target: labels.id })
          .returning(labelColumns)
          .pipe(Effect.orDie);
        if (inserted) return label;
        // A replay of this creation finds its own label with the same content.
        const [existing] = yield* db
          .select(labelColumns)
          .from(labels)
          .where(and(eq(labels.profileId, profileId), eq(labels.id, label.id)))
          .pipe(Effect.orDie);
        if (!existing || existing.name !== label.name || existing.color !== label.color)
          return yield* new LabelAlreadyExists({ labelId: label.id });
        return label;
      }),
      findJobEntry: Effect.fn("findJobEntry")(function* (profileId, jobId) {
        const [row] = yield* db
          .select(entryColumns)
          .from(entries)
          .where(entriesOf(profileId, [jobId]));
        if (!row) return undefined;
        const labelIds = yield* findLabelIds(db, profileId, [jobId]);
        return {
          ...(yield* decodeEntry(row)),
          labelIds: labelIds.get(jobId) ?? [],
        };
      }, Effect.orDie),
      findJobListPage: Effect.fn("findJobListPage")(function* (profileId, page) {
        const filter = filterHash(page);
        const after =
          page.cursor === undefined
            ? undefined
            : yield* decodeCursor(page.cursor, page.sort, filter);
        const listed = and(eq(entries.profileId, profileId), isNull(entries.deletedAt));
        const versions =
          page.scope === undefined
            ? page.versions
            : page.versions.filter(({ resumeVersionId }) => page.scope?.includes(resumeVersionId));
        const matchingVersions = versions.filter(({ matching }) => matching);
        const needle = page.query?.trim();
        const matchesQuery = needle
          ? or(ilike(jobs.title, likePattern(needle)), ilike(jobs.company, likePattern(needle)))
          : undefined;
        // Job IDs are `<source>:<id>`, or `submitted:<site>:<id>` for submitted postings; a
        // posting date range excludes jobs without a date.
        const fromSources = page.sources?.length
          ? or(
              ...page.sources.map((source) =>
                like(
                  jobs.jobId,
                  Schema.is(jobSourceSchema)(source) ? `${source}:%` : `submitted:${source}:%`,
                ),
              ),
            )
          : undefined;
        const postedFrom = page.posted?.from;
        const postedTo = page.posted?.to;
        const inPostedRange = and(
          postedFrom && gte(jobs.datePosted, DateTime.toDateUtc(postedFrom)),
          postedTo && lt(jobs.datePosted, DateTime.toDateUtc(postedTo)),
        );
        const ofLocationTypes = page.locationTypes?.length
          ? arrayOverlaps(jobs.locationTypes, [...page.locationTypes])
          : undefined;
        const narrowed = and(
          matchesQuery,
          inPostedRange,
          fromSources,
          inCountries(page.countries),
          ofLocationTypes,
        );
        // Best match score per job among the versions' matches, one grouped scan: CV relevance
        // scaled by level fit, cv × (0.5 + 0.5 × level); null unless a match has both.
        const scores = db
          .select({
            jobId: scopeMatches.jobId,
            best: sql<
              number | null
            >`max((${scopeMatches.classifierResults}->'cv-relevance'->>'score')::double precision * (0.5 + 0.5 * (${scopeMatches.classifierResults}->'seniority-fit'->>'score')::double precision))`.as(
              "best",
            ),
          })
          .from(scopeMatches)
          .where(eligibleMatches(scopeMatches, versions))
          .groupBy(scopeMatches.jobId)
          .as("scores");
        const score = sql`${scores.best}`;
        const dateKey = sql<string>`${jobs.datePosted}::text`;
        const byScore = page.sort === "best-match" || page.sort === "worst-match";
        const reversed = page.sort === "oldest" || page.sort === "worst-match";
        const afterNewest = (key: readonly [string, string]) =>
          or(
            sql`${jobs.datePosted} < ${key[0]}::timestamptz`,
            and(sql`${jobs.datePosted} = ${key[0]}::timestamptz`, gt(jobs.jobId, key[1])),
          );
        // Oldest is newest's exact reverse; worst match flips only the score.
        const afterDate =
          page.sort === "oldest"
            ? (key: readonly [string, string]) =>
                or(
                  sql`${jobs.datePosted} > ${key[0]}::timestamptz`,
                  and(sql`${jobs.datePosted} = ${key[0]}::timestamptz`, lt(jobs.jobId, key[1])),
                )
            : afterNewest;
        const afterCursor =
          after === undefined
            ? undefined
            : after.length === 2
              ? afterDate(after)
              : after[0] === null
                ? and(sql`${score} is null`, afterDate([after[1], after[2]]))
                : or(
                    reversed
                      ? sql`${score} > ${after[0]}::double precision`
                      : sql`${score} < ${after[0]}::double precision`,
                    and(
                      sql`${score} = ${after[0]}::double precision`,
                      afterDate([after[1], after[2]]),
                    ),
                    sql`${score} is null`,
                  );
        const inFolder = folderWhere(page.folder);

        return yield* db
          .transaction(
            (tx) =>
              Effect.gen(function* () {
                const listedJobs = tx
                  .select({
                    ...entryColumns,
                    ...jobFactColumns,
                    dateKey,
                    ...(byScore && {
                      score: sql<string | null>`${score}::text`,
                    }),
                  })
                  .from(entries)
                  .innerJoin(jobs, listedJobCopy)
                  .$dynamic();
                const rows = yield* (
                  byScore
                    ? listedJobs.leftJoin(scores, eq(scores.jobId, entries.jobId))
                    : listedJobs
                )
                  .where(and(listed, inFolder, narrowed, afterCursor))
                  .orderBy(
                    ...(byScore
                      ? [reversed ? sql`${score} asc nulls last` : sql`${score} desc nulls last`]
                      : []),
                    page.sort === "oldest" ? asc(jobs.datePosted) : desc(jobs.datePosted),
                    page.sort === "oldest" ? desc(jobs.jobId) : asc(jobs.jobId),
                  )
                  .limit(page.limit + 1);
                const pageRows = rows.slice(0, page.limit);
                const last = pageRows.at(-1);
                const next =
                  rows.length > page.limit && last
                    ? encodeCursor(
                        page.sort,
                        filter,
                        byScore
                          ? [
                              ("score" in last ? last.score : null) ?? null,
                              last.dateKey,
                              last.jobId,
                            ]
                          : [last.dateKey, last.jobId],
                      )
                    : null;
                const jobIds = yield* Effect.forEach(pageRows, (row) => decodeJobId(row.jobId));
                const labelIds = yield* findLabelIds(tx, profileId, jobIds);
                const artifactCounts = yield* findArtifactCounts(tx, profileId, jobIds);
                const matches = Map.groupBy(
                  yield* findMatchSummaries(tx, page.versions, jobIds),
                  (match) => match.jobId,
                );
                const items = yield* Effect.forEach(pageRows, (row) =>
                  Effect.gen(function* () {
                    const entry = yield* decodeEntry(row);
                    return {
                      ...entry,
                      ...(yield* decodeJobFacts(row)),
                      labelIds: labelIds.get(entry.jobId) ?? [],
                      artifactCount: artifactCounts.get(entry.jobId) ?? 0,
                      matches: matches.get(entry.jobId) ?? [],
                    } satisfies StoredListedJob;
                  }),
                );
                const total =
                  page.cursor === undefined
                    ? yield* countOf(
                        tx
                          .select({ n: countInt })
                          .from(entries)
                          .innerJoin(jobs, listedJobCopy)
                          .where(and(listed, inFolder, narrowed)),
                      )
                    : null;
                if (!page.counts) return { items, next, total, counts: null };

                const labelRows = yield* tx
                  .select({ id: labels.id })
                  .from(labels)
                  .where(eq(labels.profileId, profileId))
                  .orderBy(asc(labels.createdAt), asc(labels.id));
                const countedFolders: ReadonlyArray<JobListFolder> = [
                  ...(["inbox", "starred", "archive", "all", "trash"] as const).map((kind) => ({
                    kind,
                  })),
                  ...stageSchema.literals.map((stage) => ({
                    kind: "stage" as const,
                    stage,
                  })),
                ];
                const profileLabelIds = yield* Effect.forEach(labelRows, (row) =>
                  decodeLabelId(row.id),
                );
                const [folderRow] = yield* tx
                  .select(
                    Object.fromEntries(
                      countedFolders.flatMap((folder, index) => {
                        const where = folderWhere(folder) ?? sql`true`;
                        return [
                          [`t${index}`, sql<number>`(count(*) filter (where ${where}))::int`],
                          [
                            `u${index}`,
                            sql<number>`(count(*) filter (where ${where} and ${entries.seenAt} is null))::int`,
                          ],
                        ];
                      }),
                    ),
                  )
                  .from(entries)
                  .innerJoin(jobs, listedJobCopy)
                  .where(listed);
                // Grouped by label: one join, not a membership lookup per job and label.
                const labelCountRows = yield* tx
                  .select({
                    labelId: entryLabels.labelId,
                    total: countInt,
                    unseen: sql<number>`(count(*) filter (where ${entries.seenAt} is null))::int`,
                  })
                  .from(entries)
                  .innerJoin(jobs, listedJobCopy)
                  .innerJoin(
                    entryLabels,
                    and(
                      eq(entryLabels.profileId, entries.profileId),
                      eq(entryLabels.jobId, entries.jobId),
                    ),
                  )
                  .where(and(listed, isNull(entries.trashedAt)))
                  .groupBy(entryLabels.labelId);
                const labelCounts = new Map(labelCountRows.map((row) => [row.labelId, row]));
                const all = yield* countOf(
                  tx
                    .select({ n: countInt })
                    .from(entries)
                    .innerJoin(jobs, listedJobCopy)
                    .where(listed),
                );
                // Jobs each resume scores, each once.
                const resumes = yield* Effect.forEach(
                  [...Map.groupBy(page.versions, ({ resumeId }) => resumeId)],
                  ([resumeId, resumeVersions]) =>
                    countOf(
                      tx
                        .select({ n: sql<number>`count(distinct ${entries.jobId})::int` })
                        .from(entries)
                        .innerJoin(jobs, listedJobCopy)
                        .innerJoin(matchListItems, eq(matchListItems.jobId, entries.jobId))
                        .where(and(listed, eligibleMatches(matchListItems, resumeVersions))),
                    ).pipe(Effect.map((total) => ({ resumeId, total }))),
                );
                // Matching counters (they drive discovery polling) skip jobs excluded from
                // matching: trashed or archived ones get no new matches or classifier results.
                const included = and(listed, isNull(entries.trashedAt), isNull(entries.archivedAt));
                const scopeMatchCount = (condition?: SQL) =>
                  countOf(
                    tx
                      .select({ n: countInt })
                      .from(entries)
                      .innerJoin(jobs, listedJobCopy)
                      .innerJoin(matchListItems, eq(matchListItems.jobId, entries.jobId))
                      .where(
                        and(included, eligibleMatches(matchListItems, matchingVersions), condition),
                      ),
                  );
                // Not joined with job copies: emptyTrash deletes entries without one too.
                const trashAll = yield* countOf(
                  tx
                    .select({ n: countInt })
                    .from(entries)
                    .where(and(listed, isNotNull(entries.trashedAt))),
                );
                const processing = yield* scopeMatchCount(
                  eq(matchListItems.assessmentStatus, "processing"),
                );
                const matched = yield* scopeMatchCount();
                // Count eligible included pairs, not every job × every version.
                const eligiblePairs = yield* countOf(
                  tx
                    .select({
                      n: sql<number>`coalesce(sum(${sql.join(
                        [
                          sql`${matchingVersions.filter(({ matchingScope }) => matchingScope.kind === "global").length}::int`,
                          ...matchingVersions.flatMap(({ matchingScope }) =>
                            matchingScope.kind === "job"
                              ? [
                                  sql`case when ${entries.jobId} = ${matchingScope.jobId} then 1 else 0 end`,
                                ]
                              : [],
                          ),
                        ],
                        sql` + `,
                      )}), 0)::int`,
                    })
                    .from(entries)
                    .innerJoin(jobs, listedJobCopy)
                    .where(included),
                );
                // Some classifier result absent.
                const unclassified = yield* scopeMatchCount(
                  sql`not (${matchListItems.classifierResults} ?& array[${sql.join(
                    matchClassifierIdSchema.literals.map((id) => sql`${id}`),
                    sql`, `,
                  )}]::text[])`,
                );
                return {
                  items,
                  next,
                  total,
                  counts: {
                    folders: [
                      ...countedFolders.map((folder, index) => ({
                        folder,
                        total: folderRow?.[`t${index}`] ?? 0,
                        unseen: folderRow?.[`u${index}`] ?? 0,
                      })),
                      ...profileLabelIds.map((labelId) => ({
                        folder: { kind: "label" as const, labelId },
                        total: labelCounts.get(labelId)?.total ?? 0,
                        unseen: labelCounts.get(labelId)?.unseen ?? 0,
                      })),
                    ],
                    all,
                    resumes,
                    trashAll,
                    processing,
                    pending: eligiblePairs - matched,
                    unclassified,
                  },
                } satisfies StoredJobListPage;
              }),
            { isolationLevel: "repeatable read", accessMode: "read only" },
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }),
      findMatches: Effect.fn("findMatches")(
        (versions, jobIds) => findMatchSummaries(db, versions, jobIds),
        Effect.orDie,
      ),
      saveJobLabel: Effect.fn("saveJobLabel")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, _entries, profileId) =>
          Effect.gen(function* () {
            const [label] = yield* tx
              .select({ id: labels.id })
              .from(labels)
              .where(and(eq(labels.id, input.labelId), eq(labels.profileId, profileId)))
              .for("share");
            if (!label) return yield* new LabelNotFound({ labelId: input.labelId });
            const jobIds = [...new Set(input.jobIds)];
            const memberships = and(
              eq(entryLabels.profileId, profileId),
              inArray(entryLabels.jobId, jobIds),
            );
            if (input.present) {
              yield* tx
                .insert(entryLabels)
                .values(
                  jobIds.map((jobId) => ({
                    profileId,
                    jobId,
                    labelId: label.id,
                  })),
                )
                .onConflictDoNothing();
            } else {
              yield* tx
                .delete(entryLabels)
                .where(and(memberships, eq(entryLabels.labelId, label.id)));
            }
            const rows = yield* tx
              .select({
                jobId: entryLabels.jobId,
                labelId: entryLabels.labelId,
              })
              .from(entryLabels)
              .innerJoin(labels, eq(labels.id, entryLabels.labelId))
              .where(and(memberships, eq(labels.profileId, profileId)))
              .orderBy(asc(entryLabels.addedAt), asc(entryLabels.labelId));
            const byJob = Map.groupBy(rows, (row) => row.jobId);
            return yield* Effect.forEach(jobIds, (jobId) =>
              Effect.map(
                Effect.forEach(byJob.get(jobId) ?? [], (row) => decodeLabelId(row.labelId)),
                (labelIds) => ({ jobId, labelIds }),
              ),
            );
          }),
        );
      }),
      saveJobSeen: Effect.fn("saveJobSeen")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, selected) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(entries)
              .set({
                seenAt: input.seen ? sql`coalesce(${entries.seenAt}, now())` : null,
              })
              .where(selected)
              .returning({
                jobId: entries.jobId,
                seenAt: entries.seenAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.map(decodeJobId(row.jobId), (jobId) => ({
                jobId,
                seenAt: nullableDateTime(row.seenAt),
              })),
            );
          }),
        );
      }),
      saveJobStage: Effect.fn("saveJobStage")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, selected) =>
          Effect.gen(function* () {
            const changed = sql`${entries.stage} is distinct from ${input.stage}`;
            const rows = yield* tx
              .update(entries)
              .set({
                stage: input.stage,
                stageChangedAt: sql`case when ${changed} then now() else ${entries.stageChangedAt} end`,
                // Setting any stage, including the Inbox (null), takes a job out of the archive.
                archivedAt: null,
                ...stageAtUpdate(input.stage, changed),
                ...(input.stage === "applied" &&
                  input.appliedResumeVersionId !== undefined && {
                    appliedResumeVersionId: input.appliedResumeVersionId,
                  }),
                seenAt: sql`case when ${changed} then coalesce(${entries.seenAt}, now()) else ${entries.seenAt} end`,
              })
              .where(selected)
              .returning({
                jobId: entries.jobId,
                stage: entries.stage,
                stageChangedAt: entries.stageChangedAt,
                archivedAt: entries.archivedAt,
                ...stageAtColumns,
                appliedResumeVersionId: entries.appliedResumeVersionId,
                seenAt: entries.seenAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.gen(function* () {
                return {
                  jobId: yield* decodeJobId(row.jobId),
                  stage: row.stage,
                  stageChangedAt: nullableDateTime(row.stageChangedAt),
                  archivedAt: nullableDateTime(row.archivedAt),
                  stageAt: decodeStageAt(row),
                  appliedResumeVersionId: yield* decodeNullableResumeVersionId(
                    row.appliedResumeVersionId,
                  ),
                  seenAt: nullableDateTime(row.seenAt),
                };
              }),
            );
          }),
        );
      }),
      saveJobStarred: Effect.fn("saveJobStarred")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, selected) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(entries)
              .set({
                starredAt: input.starred ? sql`coalesce(${entries.starredAt}, now())` : null,
              })
              .where(selected)
              .returning({
                jobId: entries.jobId,
                starredAt: entries.starredAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.map(decodeJobId(row.jobId), (jobId) => ({
                jobId,
                starredAt: nullableDateTime(row.starredAt),
              })),
            );
          }),
        );
      }),
      saveJobArchived: Effect.fn("saveJobArchived")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, selected) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(entries)
              .set({
                archivedAt: input.archived ? sql`coalesce(${entries.archivedAt}, now())` : null,
                seenAt: sql`coalesce(${entries.seenAt}, now())`,
              })
              .where(selected)
              .returning({
                jobId: entries.jobId,
                archivedAt: entries.archivedAt,
                seenAt: entries.seenAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.map(decodeJobId(row.jobId), (jobId) => ({
                jobId,
                archivedAt: nullableDateTime(row.archivedAt),
                seenAt: nullableDateTime(row.seenAt),
              })),
            );
          }),
        );
      }),
      saveJobTrashed: Effect.fn("saveJobTrashed")(function* (profileId, input) {
        return yield* withJobEntries(profileId, input, (tx, selected) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(entries)
              .set({
                trashedAt: input.trashed ? sql`coalesce(${entries.trashedAt}, now())` : null,
                seenAt: sql`coalesce(${entries.seenAt}, now())`,
              })
              .where(selected)
              .returning({
                jobId: entries.jobId,
                trashedAt: entries.trashedAt,
                seenAt: entries.seenAt,
              });
            return yield* Effect.forEach(rows, (row) =>
              Effect.map(decodeJobId(row.jobId), (jobId) => ({
                jobId,
                trashedAt: nullableDateTime(row.trashedAt),
                seenAt: nullableDateTime(row.seenAt),
              })),
            );
          }),
        );
      }),
      deleteTrashedJobs: Effect.fn("deleteTrashedJobs")(function* (profileId, input) {
        const rows = yield* db
          .update(entries)
          .set({ deletedAt: sql`coalesce(${entries.deletedAt}, now())` })
          .where(
            and(
              eq(entries.profileId, profileId),
              "jobIds" in input ? inArray(entries.jobId, [...new Set(input.jobIds)]) : undefined,
              isNotNull(entries.trashedAt),
              isNull(entries.deletedAt),
            ),
          )
          .returning({ jobId: entries.jobId })
          .pipe(Effect.orDie);
        return yield* Effect.forEach(rows, (row) => decodeJobId(row.jobId));
      }),
      findExcludedJobIds: Effect.fn("findExcludedJobIds")(function* (profileId, jobIds) {
        if (jobIds.length === 0) return [];
        const rows = yield* db
          .select({ jobId: entries.jobId })
          .from(entries)
          .where(
            and(
              eq(entries.profileId, profileId),
              inArray(entries.jobId, [...new Set(jobIds)]),
              excludedEntry,
            ),
          );
        return yield* Effect.forEach(rows, (row) => decodeJobId(row.jobId));
      }, Effect.orDie),
      findExcludedProfileIds: Effect.fn("findExcludedProfileIds")(function* (jobId, profileIds) {
        if (profileIds.length === 0) return [];
        const rows = yield* db
          .select({ profileId: entries.profileId })
          .from(entries)
          .where(
            and(
              eq(entries.jobId, jobId),
              inArray(entries.profileId, [...new Set(profileIds)]),
              excludedEntry,
            ),
          );
        return yield* Effect.forEach(rows, (row) => decodeProfileId(row.profileId));
      }, Effect.orDie),
      saveAppliedResumeVersion: Effect.fn("saveAppliedResumeVersion")(function* (profileId, input) {
        return yield* withJobEntries(profileId, { jobIds: [input.jobId] }, (tx, selected) =>
          Effect.gen(function* () {
            const [row] = yield* tx
              .update(entries)
              .set({ appliedResumeVersionId: input.appliedResumeVersionId })
              .where(and(selected, isNotNull(entries.appliedAt)))
              .returning({
                jobId: entries.jobId,
                appliedResumeVersionId: entries.appliedResumeVersionId,
              });
            if (!row) return yield* new JobNotApplied({ jobId: input.jobId });
            return {
              jobId: yield* decodeJobId(row.jobId),
              appliedResumeVersionId: yield* decodeNullableResumeVersionId(
                row.appliedResumeVersionId,
              ),
            };
          }),
        );
      }),
      findArtifacts: Effect.fn("findArtifacts")(function* (profileId, jobId) {
        const rows = yield* db
          .select(artifactColumns)
          .from(artifacts)
          .where(and(eq(artifacts.profileId, profileId), eq(artifacts.jobId, jobId)));
        return (yield* Effect.forEach(rows, decodeArtifact)).toSorted(compareArtifacts);
      }, Effect.orDie),
      createArtifact: Effect.fn("createArtifact")(function* (profileId, input) {
        return yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              // Shared lock: deleting the entry from the trash waits, or this sees it deleted.
              const [entry] = yield* tx
                .select({ jobId: entries.jobId })
                .from(entries)
                .where(entriesOf(profileId, [input.jobId]))
                .for("share");
              if (!entry) return yield* new JobNotInJobList();
              const [inserted] = yield* tx
                .insert(artifacts)
                .values({
                  profileId,
                  id: input.id,
                  jobId: input.jobId,
                  kind: input.kind,
                  direction: input.direction,
                  title: input.title,
                  body: input.body,
                  date: input.date,
                })
                .onConflictDoNothing({ target: [artifacts.profileId, artifacts.id] })
                .returning(artifactColumns);
              if (inserted) return yield* decodeArtifact(inserted);
              // A replay of this creation finds its own artifact on the same job, unchanged.
              const [existing] = yield* tx
                .select({ ...artifactColumns, jobId: artifacts.jobId })
                .from(artifacts)
                .where(and(eq(artifacts.profileId, profileId), eq(artifacts.id, input.id)))
                .for("update");
              if (!existing || existing.jobId !== input.jobId || !sameContent(existing, input))
                return yield* new ArtifactAlreadyExists({ id: input.id });
              return yield* decodeArtifact(existing);
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }),
      updateArtifact: Effect.fn("updateArtifact")(function* (profileId, input) {
        return yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const owned = and(eq(artifacts.profileId, profileId), eq(artifacts.id, input.id));
              // A deleted entry's artifacts are kept but unreachable.
              const [current] = yield* tx
                .select(artifactColumns)
                .from(artifacts)
                .where(and(owned, onListedEntry))
                .for("update");
              if (!current) return yield* new ArtifactNotFound({ id: input.id });
              if (sameContent(current, input)) return yield* decodeArtifact(current);
              const [row] = yield* tx
                .update(artifacts)
                .set({
                  kind: input.kind,
                  direction: input.direction,
                  title: input.title,
                  body: input.body,
                  date: input.date,
                  updatedAt: sql`now()`,
                })
                .where(owned)
                .returning(artifactColumns);
              if (!row) return yield* Effect.die(new Error("The locked artifact was not updated"));
              return yield* decodeArtifact(row);
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }),
      deleteArtifact: Effect.fn("deleteArtifact")(function* (profileId, id) {
        yield* db
          .delete(artifacts)
          .where(and(eq(artifacts.profileId, profileId), eq(artifacts.id, id), onListedEntry));
      }, Effect.orDie),
    });
  }),
);

/** An artifact whose entry is not deleted; a deleted entry's artifacts are kept but unreachable. */
const onListedEntry = sql`exists (select 1 from ${entries} where ${entries.profileId} = ${artifacts.profileId} and ${entries.jobId} = ${artifacts.jobId} and ${entries.deletedAt} is null)`;

/** The columns an artifact read returns. */
const artifactColumns = {
  id: artifacts.id,
  kind: artifacts.kind,
  direction: artifacts.direction,
  title: artifacts.title,
  body: artifacts.body,
  date: artifacts.date,
  createdAt: artifacts.createdAt,
  updatedAt: artifacts.updatedAt,
};

type ArtifactRow = {
  [K in keyof typeof artifactColumns]: (typeof artifacts.$inferSelect)[K];
};

/** Whether a stored artifact already has this kind, direction, title, body and date. */
const sameContent = (row: ArtifactRow, content: ArtifactContent) =>
  row.kind === content.kind &&
  row.direction === content.direction &&
  row.title === content.title &&
  row.body === content.body &&
  row.date === content.date;

/** A stored artifact, decoded with the owner's schema; bad stored data is a defect. */
const decodeArtifact = (row: ArtifactRow) =>
  Schema.decodeUnknownEffect(artifactSchema)({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }).pipe(Effect.orDie);

/** The summary columns of a match's list facts; all NULL while assessments are absent. */
const summaryColumns = (summary: MatchSummary | null) => ({
  requiredMet: summary?.required.met ?? null,
  requiredNotMet: summary?.required.not_met ?? null,
  requiredUnknown: summary?.required.unknown ?? null,
  preferredMet: summary?.preferred.met ?? null,
  preferredNotMet: summary?.preferred.not_met ?? null,
  preferredUnknown: summary?.preferred.unknown ?? null,
});

/** A nullable `timestamptz` column as the contracts' nullable `DateTime.Utc`. */
function nullableDateTime(date: Date | null): DateTime.Utc | null {
  return date === null ? null : DateTime.fromDateUnsafe(date);
}

/** An entry excluded from its profile's matching: deleted, trashed or archived. */
const excludedEntry = or(
  isNotNull(entries.deletedAt),
  isNotNull(entries.trashedAt),
  isNotNull(entries.archivedAt),
);

// Stored data is decoded with its owners' schemas; bad stored data is a defect.
const decodeProfileId = (id: string) =>
  Schema.decodeUnknownEffect(profileIdSchema)(id).pipe(Effect.orDie);
const decodeJobId = (id: string) => Schema.decodeUnknownEffect(jobIdSchema)(id).pipe(Effect.orDie);
const decodeResumeVersionId = (id: string) =>
  Schema.decodeUnknownEffect(resumeVersionIdSchema)(id).pipe(Effect.orDie);

const decodeNullableResumeVersionId = (id: string | null) =>
  id === null ? Effect.succeed(null) : decodeResumeVersionId(id);
const decodeLabelId = (id: string) =>
  Schema.decodeUnknownEffect(labelSchema.fields.id)(id).pipe(Effect.orDie);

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

/** Joins a job list entry to its job copy, once the copy has posting facts. */
const listedJobCopy = and(eq(jobs.jobId, entries.jobId), isNotNull(jobs.postingRevision));

/** A second reference to the matches table, for subqueries correlated with a listed job. */
const scopeMatches = alias(matchListItems, "scope_matches");

/** Profile supplies scopes; SQL touches only job-list's own match copies. */
const eligibleMatches = (
  table: typeof matchListItems | typeof scopeMatches,
  versions: ReadonlyArray<ScopedVersion>,
) =>
  or(
    inArray(
      table.resumeVersionId,
      versions
        .filter(({ matchingScope }) => matchingScope.kind === "global")
        .map(({ resumeVersionId }) => resumeVersionId),
    ),
    ...versions.flatMap(({ resumeVersionId, matchingScope }) =>
      matchingScope.kind === "job"
        ? [and(eq(table.resumeVersionId, resumeVersionId), eq(table.jobId, matchingScope.jobId))]
        : [],
    ),
  );

const countInt = sql<number>`count(*)::int`;

/** The single count row's value. */
const countOf = <E, R>(query: Effect.Effect<ReadonlyArray<{ n: number }>, E, R>) =>
  Effect.map(query, ([row]) => row?.n ?? 0);

/** The folder's condition on a listed job; undefined for "any". */
function folderWhere(folder: JobListFolder): SQL | undefined {
  if (folder.kind === "any") return undefined;
  if (folder.kind === "trash") return isNotNull(entries.trashedAt);
  const untrashed = isNull(entries.trashedAt);
  switch (folder.kind) {
    case "inbox":
      return and(untrashed, isNull(entries.stage), isNull(entries.archivedAt));
    case "archive":
      return and(untrashed, isNotNull(entries.archivedAt));
    case "starred":
      return and(untrashed, isNotNull(entries.starredAt));
    case "all":
      return untrashed;
    case "stage":
      return and(untrashed, eq(entries.stage, folder.stage));
    case "label":
      return and(
        untrashed,
        sql`exists (select 1 from ${entryLabels} where ${entryLabels.profileId} = ${entries.profileId} and ${entryLabels.jobId} = ${entries.jobId} and ${entryLabels.labelId} = ${folder.labelId})`,
      );
  }
}

/** A LIKE pattern containing `text` literally; backslash is Postgres's default LIKE escape. */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

/** The job facts a list row reads from job-list's copy. */
const jobFactColumns = {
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
  jobClassifiers: jobs.jobClassifiers,
};

const decodePostingFacts = Schema.decodeUnknownEffect(postingFactsSchema);
const decodeJobClassifiers = Schema.decodeUnknownEffect(jobClassifierResultsSchema);

/** A stored copy's facts as the job list contract shows them; bad stored facts are defects. */
const decodeJobFacts = (
  row: {
    jobId: string;
    datePosted: Date | null;
    lastFetchedAt: Date | null;
    jobClassifiers: unknown;
  } & Record<string, unknown>,
) =>
  Effect.all({
    posting: decodePostingFacts({
      title: row.title,
      company: row.company,
      url: row.url,
      datePosted: row.datePosted?.toISOString(),
      lastFetchedAt: row.lastFetchedAt?.toISOString(),
      offline: row.offline,
      salary: row.salary,
      employmentType: row.employmentType,
      locationTypes: row.locationTypes,
      candidateCountries: row.candidateCountries,
    }),
    jobClassifiers: decodeJobClassifiers(row.jobClassifiers),
  }).pipe(Effect.orDie);

/** The sort keys after which a cursor continues: date and job ID, best match with the score first. */
type CursorKey = readonly [string, string] | readonly [string | null, string, string];

/** Ties a cursor to the folder, scope, query and filters it was read with. */
const filterHash = ({
  folder,
  resumeId,
  query,
  posted,
  sources,
  countries,
  locationTypes,
}: Pick<
  JobListPageQuery,
  "folder" | "resumeId" | "query" | "posted" | "sources" | "countries" | "locationTypes"
>) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        folder,
        resumeId ?? null,
        query?.trim() ?? "",
        posted?.from === undefined ? null : DateTime.formatIso(posted.from),
        posted?.to === undefined ? null : DateTime.formatIso(posted.to),
        [...new Set(sources)].sort(),
        [...new Set(countries?.include)].sort(),
        [...new Set(countries?.exclude)].sort(),
        [...new Set(locationTypes)].sort(),
      ]),
    )
    .digest("base64url")
    .slice(0, 16);

/**
 * Jobs open to candidates in any included country (by the country or a region holding it) and
 * listing no excluded one; with any country given, only jobs that state candidate countries.
 */
const inCountries = (countries: JobListPageQuery["countries"]) => {
  const include = countries?.include ?? [];
  const exclude = countries?.exclude ?? [];
  if (include.length === 0 && exclude.length === 0) return undefined;
  return and(
    sql`cardinality(${jobs.candidateCountries}) > 0`,
    include.length > 0
      ? arrayOverlaps(jobs.candidateCountries, [...new Set(include.flatMap(candidateCountriesFor))])
      : undefined,
    exclude.length > 0
      ? sql`not (${arrayOverlaps(jobs.candidateCountries, [...exclude])})`
      : undefined,
  );
};

const encodeCursor = (sort: JobListSort, filter: string, key: CursorKey): JobListCursor =>
  Schema.decodeSync(jobListCursorSchema)(
    Buffer.from(JSON.stringify({ v: 1, s: sort, h: filter, k: key })).toString("base64url"),
  );

/** Postgres `timestamptz::text`, e.g. "2026-10-24 17:00:11.275+00". */
const timestampText =
  /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?[+-](\d{2})(:(\d{2}))?$/;

/** Whether `value` is a possible `timestamptz::text`: a real calendar date and time, a real offset. */
const isTimestampText = (value: unknown): value is string => {
  const parts = typeof value === "string" ? timestampText.exec(value) : null;
  if (!parts) return false;
  const [year, month, day, hour, minute, second, , offsetHour, , offsetMinute] = parts
    .slice(1)
    .map((part) => (part === undefined ? 0 : Number(part.replace(/^[.:]/, ""))));
  const date = new Date(Date.UTC(year!, month! - 1, day!, hour!, minute!, second!));
  return (
    year! >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month! - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second &&
    offsetHour! <= 15 &&
    offsetMinute! < 60
  );
};

/** A Postgres `double precision::text` of a finite number. */
const isScoreText = (value: unknown): value is string => {
  const parts = typeof value === "string" ? /^-?(\d+(?:\.\d+)?)(e[+-]?\d+)?$/i.exec(value) : null;
  if (!parts) return false;
  const number = Number(value);
  // Postgres rejects values outside double range, including nonzero ones that underflow to 0.
  return Number.isFinite(number) && (number !== 0 || /^[0.]+$/.test(parts[1]!));
};

const decodeCursor = (cursor: JobListCursor, sort: JobListSort, filter: string) => {
  const invalid = Effect.fail(new InvalidCursor({ cursor }));
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString());
  } catch {
    return invalid;
  }
  if (typeof parsed !== "object" || parsed === null) return invalid;
  const { v, s, h, k } = parsed as Record<string, unknown>;
  if (v !== 1 || s !== sort || h !== filter || !Array.isArray(k)) return invalid;
  const isDate = isTimestampText;
  const isId = (value: unknown): value is string => typeof value === "string" && value !== "";
  if (sort === "newest" || sort === "oldest") {
    const [date, id] = k;
    return k.length === 2 && isDate(date) && isId(id)
      ? Effect.succeed<CursorKey>([date, id])
      : invalid;
  }
  const [score, date, id] = k;
  const validScore = score === null || isScoreText(score);
  return k.length === 3 && validScore && isDate(date) && isId(id)
    ? Effect.succeed<CursorKey>([score as string | null, date, id])
    : invalid;
};
