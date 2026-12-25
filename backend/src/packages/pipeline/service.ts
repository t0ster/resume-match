/** The pipeline service, its interface and layer, and its event ports. */
export * as Pipeline from "./service";

import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import type { SubmittedPosting } from "#packages/postings/schema";
import { Postings } from "#packages/postings/service";
import { matchesJob, type ProfileId, type ResumeVersionId } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import type { JobId } from "#packages/structured-job/schema";

import { identifyPages } from "./lib/imports";
import { type MatchDetail, PipelineStore } from "./lib/store";
import { pairKey, PipelineRestate } from "./restate";
import type * as PipelineSchema from "./schema";
import {
  ImportNotFound,
  JobNotAssessable,
  SupportedSiteImportUrls,
  UnsupportedImportUrls,
} from "./schema";

/** Imports, and reads of job analyses and matches for other modules. */
export interface Interface {
  /**
   * Starts an import of the URLs for the user and returns without waiting for its pages; the
   * import and its seeds are listed at once. Resubmitting an import ID adds nothing: the first
   * submission's seeds win. Fails `UnsupportedImportUrls`, creating nothing, when any URL is
   * neither a job page nor an index page of a supported site.
   */
  readonly startImport: (
    input: PipelineSchema.StartImportInput,
  ) => Effect.Effect<void, PipelineSchema.UnsupportedImportUrls>;
  /**
   * Starts an import of submitted postings for the user and returns without waiting, as
   * `startImport`; postings sharing a job ID are one seed, the first one's.
   * Fails `SupportedSiteImportUrls`, creating nothing, when any posting's URL is on a supported
   * job site.
   */
  readonly importPostings: (
    input: PipelineSchema.ImportPostingsInput,
  ) => Effect.Effect<void, PipelineSchema.SupportedSiteImportUrls>;
  /** The user's `limit` newest imports, newest submission first; read from Postgres. */
  readonly listImports: (
    input: PipelineSchema.ListImportsInput,
  ) => Effect.Effect<ReadonlyArray<PipelineSchema.ImportSummary>>;
  /** A page of the pages found from one seed of the user's import, in discovery order. */
  readonly listImportPages: (
    input: PipelineSchema.ListImportPagesInput,
  ) => Effect.Effect<PipelineSchema.ListImportPagesOutput, PipelineSchema.ImportNotFound>;
  /** Queues the failed pages of the user's import again; a retried index page continues. */
  readonly retryImport: (
    input: PipelineSchema.ImportRef,
  ) => Effect.Effect<void, PipelineSchema.ImportNotFound>;
  /**
   * Stops the user's import: its queued pages fail "Import stopped", and visits still running
   * settle and add nothing. `retryImport` queues them again.
   */
  readonly stopImport: (
    input: PipelineSchema.ImportRef,
  ) => Effect.Effect<void, PipelineSchema.ImportNotFound>;
  /** Stored job analyses of any of the jobs; jobs never analyzed are omitted. */
  readonly listJobAnalyses: (
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<PipelineSchema.JobAnalysis>>;
  /** Stored resume analyses of any of the versions; versions never analyzed are omitted. */
  readonly listResumeAnalyses: (
    resumeVersionIds: ReadonlyArray<ResumeVersionId>,
  ) => Effect.Effect<ReadonlyArray<PipelineSchema.ResumeAnalysis>>;
  /**
   * The match of one of the profile's resume versions for a job; undefined when absent or not
   * the profile's. List visibility is the caller's.
   */
  readonly getMatch: (
    profileId: ProfileId,
    resumeVersionId: ResumeVersionId,
    jobId: JobId,
  ) => Effect.Effect<MatchDetail | undefined>;
  /**
   * Starts classifying the profile's analyzed resume versions against the jobs, without waiting;
   * for jobs that came back into its matching (see {@link JobExclusions}). Computes only missing
   * match classifier results; jobs still excluded are skipped.
   */
  readonly classifyJobs: (
    profileId: ProfileId,
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<void>;
  /**
   * Starts assessing each analyzed version of the user's resume in scope for the job, without
   * waiting; each computes its criterion assessments unless stored, retrying failed ones, and
   * extracts the job's structured job first when absent. Fails `JobNotAssessable` when the resume
   * has no such version or the user has not imported the job. Exclusion is the caller's to check:
   * a job the user's matching excludes starts nothing.
   */
  readonly assessJobMatches: (
    input: PipelineSchema.AssessJobMatchesInput,
  ) => Effect.Effect<void, PipelineSchema.JobNotAssessable>;
}

/**
 * Pipeline: turns postings and resumes into job analyses and matches. Imports job pages and index
 * pages per user (persisted with their pages), keeps the import log that scopes matching, analyzes jobs and matches each user's imported jobs with
 * their analyzed resume versions; structures resume versions. Runs on Restate (`./restate`); publishes `JobImported`,
 * `JobAnalysisChanged` and `MatchChanged`. Infrastructure failures are defects.
 */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/pipeline/Pipeline",
) {}

/** The pipeline backed by its store, profiles and Restate ingress clients. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* PipelineStore.Service;
    const profile = yield* Profile.Service;
    // Bound to the process transport (ingress): calls are never journaled, even inside a handler.
    const imports = Restate.Client.orDie(yield* Restate.makeClient(PipelineRestate.Imports));
    const matchingTriggers = Restate.Client.orDie(
      yield* Restate.makeClient(PipelineRestate.MatchingTriggers),
    );
    const pairMatching = Restate.Client.orDie(
      yield* Restate.makeClient(PipelineRestate.PairMatching),
    );

    /** The user's import; fails `ImportNotFound` when absent or another user's. */
    const ownImport = Effect.fnUntraced(function* ({ userId, importId }: PipelineSchema.ImportRef) {
      const profileId = yield* profile.getProfileId(userId);
      const owner = yield* store.findImportOwner(importId);
      if (profileId === undefined || owner !== profileId) {
        return yield* new ImportNotFound({ importId });
      }
    });

    return Service.of({
      startImport: Effect.fn("Pipeline.startImport")(function* ({ userId, importId, urls }) {
        const { pages, unsupported } = yield* identifyPages(urls);
        if (unsupported.length > 0) {
          return yield* new UnsupportedImportUrls({ urls: unsupported.map((url) => url.href) });
        }
        // Namespaced by user, so another user's import ID never returns this user's result.
        yield* imports.start(
          { userId, importId, seeds: pages },
          { idempotencyKey: `${userId}:${importId}` },
        );
      }),
      importPostings: Effect.fn("Pipeline.importPostings")(function* ({
        userId,
        importId,
        postings,
      }) {
        const keyed = new Map<JobId, SubmittedPosting>();
        const supportedSite: Array<string> = [];
        for (const posting of postings) {
          const key = Postings.submittedJobId(posting);
          if (!key) supportedSite.push(posting.metadata.url.href);
          else if (!keyed.has(key)) keyed.set(key, posting);
        }
        if (supportedSite.length > 0) {
          return yield* new SupportedSiteImportUrls({ urls: supportedSite });
        }
        // Namespaced by user, as `startImport`'s.
        yield* imports.startPostings(
          {
            userId,
            importId,
            postings: [...keyed].map(([key, posting]) => ({ key, posting })),
          },
          { idempotencyKey: `${userId}:${importId}` },
        );
      }),
      listImports: Effect.fn("Pipeline.listImports")(function* ({ userId, limit }) {
        const profileId = yield* profile.getProfileId(userId);
        return profileId === undefined ? [] : yield* store.listImports(profileId, limit);
      }),
      listImportPages: Effect.fn("Pipeline.listImportPages")(function* (input) {
        yield* ownImport(input);
        return yield* store.listImportPages(
          input.importId,
          input.seedKey,
          input.cursor,
          input.limit,
        );
      }),
      retryImport: Effect.fn("Pipeline.retryImport")(function* (input) {
        yield* ownImport(input);
        yield* imports.retry(input.importId);
      }),
      stopImport: Effect.fn("Pipeline.stopImport")(function* (input) {
        yield* ownImport(input);
        yield* store.stopImport(input.importId);
      }),
      listJobAnalyses: Effect.fn("Pipeline.listJobAnalyses")((jobIds) =>
        store.findJobAnalyses(jobIds),
      ),
      listResumeAnalyses: Effect.fn("Pipeline.listResumeAnalyses")((resumeVersionIds) =>
        store.findResumeAnalyses(resumeVersionIds),
      ),
      getMatch: Effect.fn("Pipeline.getMatch")((profileId, resumeVersionId, jobId) =>
        store.findMatch(profileId, resumeVersionId, jobId),
      ),
      classifyJobs: Effect.fn("Pipeline.classifyJobs")(function* (profileId, jobIds) {
        yield* matchingTriggers.classifyJobs({ profileId, jobIds }, { discard: true });
      }),
      assessJobMatches: Effect.fn("Pipeline.assessJobMatches")(function* ({
        userId,
        resumeId,
        jobId,
      }) {
        const notAssessable = new JobNotAssessable({ resumeId, jobId });
        const profileId = yield* profile.getProfileId(userId);
        if (profileId === undefined || !(yield* store.hasImportedJob(profileId, jobId))) {
          return yield* notAssessable;
        }
        const versions = (yield* profile.listResumeVersions(profileId)).filter(
          (version) =>
            version.resumeId === resumeId &&
            version.textStatus === "ready" &&
            matchesJob(version.matchingScope, jobId),
        );
        const analyzed = new Set<string>(
          (yield* store.findResumeAnalyses(versions.map(({ resumeVersionId }) => resumeVersionId)))
            .filter(({ status }) => status === "ready")
            .map(({ resumeVersionId }) => resumeVersionId),
        );
        const pairs = versions
          .filter(({ resumeVersionId }) => analyzed.has(resumeVersionId))
          .map(({ resumeVersionId }) => ({ profileId, resumeVersionId, jobId }));
        if (pairs.length === 0) return yield* notAssessable;
        yield* Effect.forEach(
          pairs,
          (pair) => pairMatching.key(pairKey(pair)).assessMissing(pair, { discard: true }),
          { discard: true },
        );
      }),
    });
  }),
).pipe(Layer.provide([PipelineStore.layer, Profile.layer]));

/**
 * Pipeline's event port for `JobImported`: called from inside a Restate handler after the write it reports;
 * the Restate transport resolves per invocation, so its calls are journaled. Provided by the
 * Restate endpoint that serves pipeline.
 */
export interface JobImportedListenerInterface {
  readonly jobImported: (
    event: PipelineSchema.JobImported,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/** Receives {@link PipelineSchema.JobImported}. */
export class JobImportedListener extends Context.Service<
  JobImportedListener,
  JobImportedListenerInterface
>()("resume-match/pipeline/JobImportedListener") {}

/**
 * Pipeline's event port for `JobAnalysisChanged`: called from inside a Restate handler after the write it reports;
 * the Restate transport resolves per invocation, so its calls are journaled. Provided by the
 * Restate endpoint that serves pipeline.
 */
export interface JobAnalysisChangedListenerInterface {
  readonly jobAnalysisChanged: (
    event: PipelineSchema.JobAnalysisChanged,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/** Receives {@link PipelineSchema.JobAnalysisChanged}. */
export class JobAnalysisChangedListener extends Context.Service<
  JobAnalysisChangedListener,
  JobAnalysisChangedListenerInterface
>()("resume-match/pipeline/JobAnalysisChangedListener") {}

/**
 * Pipeline's event port for `MatchChanged`: called from inside a Restate handler after the write it reports;
 * the Restate transport resolves per invocation, so its calls are journaled. Provided by the
 * Restate endpoint that serves pipeline.
 */
export interface MatchChangedListenerInterface {
  readonly matchChanged: (
    event: PipelineSchema.MatchChanged,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/**
 * Which jobs a profile's matching skips; matching starts no new work for them. Read inside the
 * steps that start or continue matching, so it is always current. Provided by the Restate
 * endpoint that serves pipeline; `Pipeline.classifyJobs` starts classifying jobs that came back.
 */
export interface JobExclusionsInterface {
  /** Of `jobIds`, those the profile's matching skips. */
  readonly excludedJobIds: (
    profileId: ProfileId,
    jobIds: ReadonlyArray<JobId>,
  ) => Effect.Effect<ReadonlyArray<JobId>>;
  /** Of `profileIds`, those whose matching skips the job. */
  readonly excludedProfileIds: (
    jobId: JobId,
    profileIds: ReadonlyArray<ProfileId>,
  ) => Effect.Effect<ReadonlyArray<ProfileId>>;
}

/** Answers {@link JobExclusionsInterface}. */
export class JobExclusions extends Context.Service<JobExclusions, JobExclusionsInterface>()(
  "resume-match/pipeline/JobExclusions",
) {}

/** Receives {@link PipelineSchema.MatchChanged}. */
export class MatchChangedListener extends Context.Service<
  MatchChangedListener,
  MatchChangedListenerInterface
>()("resume-match/pipeline/MatchChangedListener") {}
