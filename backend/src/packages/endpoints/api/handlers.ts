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
import { type ResumeAnalysis } from "#packages/pipeline/schema";
import { Pipeline } from "#packages/pipeline/service";
import { Postings } from "#packages/postings/service";
import { originalVersionId, type TextStatus } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";

import { BackendApi } from "./api";

/**
 * A resume's status as the API shows it, from profile's text status and pipeline's analysis of
 * its original version: processing while either runs, failed when either failed, else ready.
 */
const resumeStatus = (
  textStatus: TextStatus,
  analysis: ResumeAnalysis | undefined,
): "processing" | "ready" | "failed" =>
  textStatus === "failed" || analysis?.status === "failed"
    ? "failed"
    : textStatus === "ready" && analysis?.status === "ready"
      ? "ready"
      : "processing";

const profileHandlers = HttpApiBuilder.group(
  BackendApi,
  "profile",
  Effect.fn(function* (handlers) {
    const profile = yield* Profile.Service;
    const pipeline = yield* Pipeline.Service;
    return handlers.handleAll({
      getProfile: ({ payload }) => profile.getProfile(payload),
      updateProfile: ({ payload }) => profile.updateProfile(payload),
      createResume: ({ payload }) => profile.createResume(payload),
      getResume: ({ payload }) =>
        Effect.gen(function* () {
          const { textStatus, markdown, ...resume } = yield* profile.getResume(payload);
          const [analysis] = yield* pipeline.listResumeAnalyses([originalVersionId(resume.id)]);
          const status = resumeStatus(textStatus, analysis);
          if (status !== "ready") return { ...resume, status };
          if (markdown === null || !analysis?.structured) {
            return yield* Effect.die(new Error(`Ready resume ${resume.id} has no content`));
          }
          return { ...resume, status, markdown, structured: analysis.structured };
        }),
      listResumes: ({ payload }) =>
        Effect.gen(function* () {
          const resumes = yield* profile.listResumes(payload);
          const analyses = new Map(
            (yield* pipeline.listResumeAnalyses(
              resumes.map(({ id }) => originalVersionId(id)),
            )).map((analysis) => [analysis.resumeVersionId, analysis]),
          );
          return resumes.map(({ textStatus, ...resume }) => ({
            ...resume,
            status: resumeStatus(textStatus, analyses.get(originalVersionId(resume.id))),
          }));
        }),
      deleteResume: ({ payload }) => profile.deleteResume(payload),
      renameResume: ({ payload }) => profile.renameResume(payload),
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
    return handlers.handleAll({
      importUrls: ({ payload }) => pipeline.importUrls(payload),
      listImports: ({ payload }) => pipeline.listImports(payload),
    });
  }),
).pipe(Layer.provide(Pipeline.layer));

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
      setJobStarred: ({ payload }) => jobList.setJobStarred(payload),
      setJobArchived: ({ payload }) => jobList.setJobArchived(payload),
      setJobTrashed: ({ payload }) => jobList.setJobTrashed(payload),
      deleteJobs: ({ payload }) => jobList.deleteJobs(payload),
      emptyTrash: ({ payload }) => jobList.emptyTrash(payload),
      setJobNote: ({ payload }) => jobList.setJobNote(payload),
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

const apiRoutes = HttpApiBuilder.layer(BackendApi).pipe(
  Layer.provide([
    profileHandlers,
    postingsHandlers,
    pipelineHandlers,
    jobListHandlers,
    notesHandlers,
  ]),
);

export const apiServerLayer = HttpRouter.serve(apiRoutes).pipe(
  Layer.provide(BunHttpServer.layer({ port: settings.apiPort })),
);

/** Runs the API until interrupted; its scope closes the listener. */
export const apiServer = Layer.launch(apiServerLayer);
