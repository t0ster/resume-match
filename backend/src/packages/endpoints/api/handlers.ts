/**
 * Implements `BackendApi` and serves it on API_PORT. User IDs are supplied by trusted callers,
 * not authenticated here. HttpApi decodes payloads before handlers run; services fail only with
 * the domain errors `BackendApi` declares. Infrastructure failures are defects: HttpApi answers
 * them with an empty 500 and the server logger records the cause.
 *
 * @packageDocumentation
 */
import { BunHttpServer } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { settings } from "#lib/config";
import { JobList } from "#packages/job-list/service";
import { Notes } from "#packages/notes/service";
import { JobNotAssessable, type ResumeAnalysis } from "#packages/pipeline/schema";
import { Pipeline } from "#packages/pipeline/service";
import { Postings } from "#packages/postings/service";
import {
  originalVersionId,
  ResumeVersionNotFound,
  type ResumeVersionId,
  type TextStatus,
} from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";
import { ResumeExport } from "#packages/resume-export/service";

import { BackendApi } from "./api";

/**
 * A resume version's status as the API shows it, from profile's text status and pipeline's
 * analysis: processing while either runs, failed when either failed, else ready. A non-matchable
 * version's is its text status alone.
 */
const resumeStatus = (
  textStatus: TextStatus,
  analysis: ResumeAnalysis | undefined,
  nonMatchable = false,
): "processing" | "ready" | "failed" =>
  textStatus === "failed" || (!nonMatchable && analysis?.status === "failed")
    ? "failed"
    : textStatus === "ready" && (nonMatchable || analysis?.status === "ready")
      ? "ready"
      : "processing";

/** A version as the API lists it, with its status from `analyses`. */
const versionSummary = (
  {
    resumeVersionId,
    parentId,
    matchingScope,
    nonMatchable,
    matchingStopped,
    title,
    createdAt,
    textStatus,
  }: Profile.StoredResumeVersion,
  analyses: ReadonlyMap<ResumeVersionId, ResumeAnalysis>,
) => ({
  id: resumeVersionId,
  parentId,
  matchingScope,
  nonMatchable,
  matchingStopped,
  title,
  createdAt,
  status: resumeStatus(textStatus, analyses.get(resumeVersionId), nonMatchable),
});

/**
 * A resume as the API shows it, with its and its versions' statuses from `analyses`; its status is
 * its original version's.
 */
const apiResume = (
  { id, title, createdAt, textStatus, versions }: Profile.StoredResume,
  analyses: ReadonlyMap<ResumeVersionId, ResumeAnalysis>,
) => ({
  id,
  title,
  createdAt,
  status: resumeStatus(
    textStatus,
    analyses.get(originalVersionId(id)),
    versions.find(({ resumeVersionId }) => resumeVersionId === originalVersionId(id))?.nonMatchable,
  ),
  versions: versions.map((version) => versionSummary(version, analyses)),
});

const profileHandlers = HttpApiBuilder.group(
  BackendApi,
  "profile",
  Effect.fn(function* (handlers) {
    const profile = yield* Profile.Service;
    const pipeline = yield* Pipeline.Service;
    /** Pipeline's analyses of the versions, by version ID. */
    const analysesOf = (versions: ReadonlyArray<Profile.StoredResumeVersion>) =>
      Effect.map(
        pipeline.listResumeAnalyses(versions.map(({ resumeVersionId }) => resumeVersionId)),
        (analyses) => new Map(analyses.map((analysis) => [analysis.resumeVersionId, analysis])),
      );
    return handlers.handleAll({
      getProfile: ({ payload }) => profile.getProfile(payload),
      updateProfile: ({ payload }) => profile.updateProfile(payload),
      createResume: ({ payload }) => profile.createResume(payload),
      getResume: ({ payload }) =>
        Effect.gen(function* () {
          const resume = yield* profile.getResume(payload);
          return apiResume(resume, yield* analysesOf(resume.versions));
        }),
      listResumes: ({ payload }) =>
        Effect.gen(function* () {
          const resumes = yield* profile.listResumes(payload);
          const analyses = yield* analysesOf(resumes.flatMap(({ versions }) => versions));
          return resumes.map((resume) => apiResume(resume, analyses));
        }),
      createResumeVersion: ({ payload }) => profile.createResumeVersion(payload),
      enableGlobalMatching: ({ payload }) => profile.enableGlobalMatching(payload),
      updateResumeVersion: ({ payload }) => profile.updateResumeVersion(payload),
      setMatchingStopped: ({ payload }) => profile.setMatchingStopped(payload),
      getResumeVersion: ({ payload: { userId, resumeVersionId } }) =>
        Effect.gen(function* () {
          const profileId = yield* profile.getProfileId(userId);
          const stored = yield* profile.getResumeVersion(resumeVersionId);
          if (!stored || stored.profileId !== profileId) {
            return yield* new ResumeVersionNotFound({ resumeVersionId });
          }
          const analyses = yield* analysesOf([stored]);
          const version = versionSummary(stored, analyses);
          if (version.status !== "ready") return { ...version, status: version.status };
          // A non-matchable version's analysis is not read.
          const structured = stored.nonMatchable
            ? null
            : (analyses.get(resumeVersionId)?.structured ?? undefined);
          if (stored.markdown === null || structured === undefined) {
            return yield* Effect.die(
              new Error(`Ready resume version ${resumeVersionId} has no content`),
            );
          }
          return { ...version, status: version.status, markdown: stored.markdown, structured };
        }),
      deleteResumeVersion: ({ payload }) => profile.deleteResumeVersion(payload),
      deleteResume: ({ payload }) => profile.deleteResume(payload),
      renameResume: ({ payload }) => profile.renameResume(payload),
      renameResumeVersion: ({ payload }) => profile.renameResumeVersion(payload),
    });
  }),
).pipe(Layer.provide([Profile.layer, Pipeline.layer]));

const postingsHandlers = HttpApiBuilder.group(
  BackendApi,
  "postings",
  Effect.fn(function* (handlers) {
    const postings = yield* Postings.Service;
    return handlers.handleAll({
      listLatestJobs: () => postings.listLatestJobs(),
    });
  }),
).pipe(Layer.provide(Postings.layer));

const pipelineHandlers = HttpApiBuilder.group(
  BackendApi,
  "pipeline",
  Effect.fn(function* (handlers) {
    const pipeline = yield* Pipeline.Service;
    const profile = yield* Profile.Service;
    const jobList = yield* JobList.Service;
    return handlers.handleAll({
      // Exclusion is job-list's: a job the user's matching excludes is not assessable.
      assessJobMatches: ({ payload }) =>
        Effect.gen(function* () {
          const profileId = yield* profile.getProfileId(payload.userId);
          const excluded =
            profileId !== undefined &&
            (yield* jobList.excludedJobIds(profileId, [payload.jobId])).length > 0;
          if (excluded) {
            return yield* new JobNotAssessable({
              resumeId: payload.resumeId,
              jobId: payload.jobId,
            });
          }
          yield* pipeline.assessJobMatches(payload);
        }),
      startImport: ({ payload }) => pipeline.startImport(payload),
      importPostings: ({ payload }) => pipeline.importPostings(payload),
      listImports: ({ payload }) => pipeline.listImports(payload),
      listImportPages: ({ payload }) => pipeline.listImportPages(payload),
      retryImport: ({ payload }) => pipeline.retryImport(payload),
      stopImport: ({ payload }) => pipeline.stopImport(payload),
    });
  }),
).pipe(Layer.provide([Pipeline.layer, Profile.layer, JobList.layer]));

const jobListHandlers = HttpApiBuilder.group(
  BackendApi,
  "jobList",
  Effect.fn(function* (handlers) {
    const jobList = yield* JobList.Service;
    return handlers.handleAll({
      listLabels: ({ payload }) => jobList.listLabels(payload),
      createLabel: ({ payload }) => jobList.createLabel(payload),
      setJobLabel: ({ payload }) => jobList.setJobLabel(payload),
      setJobSeen: ({ payload }) => jobList.setJobSeen(payload),
      setJobStage: ({ payload }) => jobList.setJobStage(payload),
      setAppliedResumeVersion: ({ payload }) => jobList.setAppliedResumeVersion(payload),
      setJobStarred: ({ payload }) => jobList.setJobStarred(payload),
      setJobArchived: ({ payload }) => jobList.setJobArchived(payload),
      setJobTrashed: ({ payload }) => jobList.setJobTrashed(payload),
      deleteJobs: ({ payload }) => jobList.deleteJobs(payload),
      emptyTrash: ({ payload }) => jobList.emptyTrash(payload),
      createArtifact: ({ payload }) => jobList.createArtifact(payload),
      updateArtifact: ({ payload }) => jobList.updateArtifact(payload),
      deleteArtifact: ({ payload }) => jobList.deleteArtifact(payload),
      getJobEntry: ({ payload }) => jobList.getJobEntry(payload),
      getMatch: ({ payload }) => jobList.getMatch(payload),
      listJobEntries: ({ payload }) => jobList.listJobEntries(payload),
    });
  }),
).pipe(Layer.provide(JobList.layer));

const notesHandlers = HttpApiBuilder.group(
  BackendApi,
  "notes",
  Effect.fn(function* (handlers) {
    const notes = yield* Notes.Service;
    return handlers.handleAll({
      listNotes: ({ payload }) => notes.listNotes(payload),
      getNote: ({ payload }) => notes.getNote(payload),
      createNote: ({ payload }) => notes.createNote(payload),
      updateNote: ({ payload }) => notes.updateNote(payload),
      setNoteTag: ({ payload }) => notes.setNoteTag(payload),
      deleteNote: ({ payload }) => notes.deleteNote(payload),
    });
  }),
).pipe(Layer.provide(Notes.layer));

const resumeExportHandlers = HttpApiBuilder.group(
  BackendApi,
  "resumeExport",
  Effect.fn(function* (handlers) {
    const resumeExport = yield* ResumeExport.Service;
    return handlers.handleAll({
      preview: ({ payload }) => resumeExport.preview(payload),
      pdf: ({ payload }) => resumeExport.pdf(payload),
      markdownPdf: ({ payload }) => resumeExport.markdownPdf(payload),
    });
  }),
).pipe(Layer.provide(ResumeExport.layer));

const apiRoutes = HttpApiBuilder.layer(BackendApi).pipe(
  Layer.provide([
    profileHandlers,
    postingsHandlers,
    pipelineHandlers,
    jobListHandlers,
    notesHandlers,
    resumeExportHandlers,
  ]),
);

export const apiServerLayer = HttpRouter.serve(apiRoutes).pipe(
  Layer.provide(BunHttpServer.layer({ port: settings.apiPort })),
);

/** Runs the API until interrupted; its scope closes the listener. */
export const apiServer = Layer.launch(apiServerLayer);
