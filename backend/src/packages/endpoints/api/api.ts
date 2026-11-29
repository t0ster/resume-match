/**
 * The backend HTTP API contract, shared by the server and its derived clients. Imports only
 * schemas and domain errors: no servers, database connections or environment variables.
 * Every operation is a POST to `/<group>/<operation>` with a JSON body.
 *
 * @packageDocumentation
 */
import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import {
  ArtifactAlreadyExists,
  ArtifactNotFound,
  artifactSchema,
  createArtifactInputSchema,
  createLabelInputSchema,
  deleteArtifactInputSchema,
  updateArtifactInputSchema,
  getJobInputSchema,
  jobEntryDetailSchema,
  getMatchInputSchema,
  InvalidCursor as JobListInvalidCursor,
  JobNotApplied,
  JobNotInJobList,
  labelSchema,
  LabelAlreadyExists,
  LabelNotFound,
  listJobEntriesInputSchema,
  listJobEntriesOutputSchema,
  listLabelsInputSchema,
  listLabelsOutputSchema,
  resumeMatchSchema,
  MatchNotFound,
  setJobArchivedInputSchema,
  setJobArchivedOutputSchema,
  setJobTrashedInputSchema,
  deleteJobsInputSchema,
  deleteJobsOutputSchema,
  emptyTrashInputSchema,
  setJobTrashedOutputSchema,
  setJobLabelInputSchema,
  setJobLabelOutputSchema,
  setJobSeenInputSchema,
  setJobSeenOutputSchema,
  setAppliedResumeVersionInputSchema,
  setAppliedResumeVersionOutputSchema,
  setJobStageInputSchema,
  setJobStageOutputSchema,
  setJobStarredInputSchema,
  setJobStarredOutputSchema,
} from "#packages/job-list/schema";
import {
  createNoteInputSchema,
  InvalidCursor as NotesInvalidCursor,
  listNotesInputSchema,
  listNotesOutputSchema,
  NoteAlreadyExists,
  NoteNotFound,
  noteRefSchema,
  noteSchema,
  setNoteTagInputSchema,
  updateNoteInputSchema,
} from "#packages/notes/schema";
import {
  assessJobMatchesInputSchema,
  ImportNotFound,
  importPostingsInputSchema,
  importRefSchema,
  JobNotAssessable,
  listImportPagesInputSchema,
  listImportPagesOutputSchema,
  listImportsInputSchema,
  listImportsOutputSchema,
  startImportInputSchema,
  SupportedSiteImportUrls,
  UnsupportedImportUrls,
} from "#packages/pipeline/schema";
import { listLatestJobsOutputSchema } from "#packages/postings/schema";
import {
  createResumeInputSchema,
  createResumeOutputSchema,
  createResumeVersionInputSchema,
  createResumeVersionOutputSchema,
  getProfileInputSchema,
  getResumeInputSchema,
  listResumesInputSchema,
  listResumesOutputSchema,
  OriginalVersionNotDeletable,
  profileSchema,
  renameResumeInputSchema,
  renameResumeVersionInputSchema,
  ResumeAlreadyExists,
  ResumeNotFound,
  resumeRefSchema,
  resumeSchema,
  ResumeVersionAlreadyExists,
  ResumeVersionNotEditable,
  ResumeVersionNotFound,
  resumeVersionRefSchema,
  resumeVersionSchema,
  updateProfileInputSchema,
  setMatchingStoppedInputSchema,
  updateResumeVersionInputSchema,
} from "#packages/profile/schema";
import {
  markdownExportInputSchema,
  ResumeNotExportable,
  resumeExportInputSchema,
} from "#packages/resume-export/schema";

/** Profile-owned profiles, resumes and their versions. */
export class ProfileApi extends HttpApiGroup.make("profile")
  .add(
    HttpApiEndpoint.post("getProfile", "/getProfile", {
      payload: getProfileInputSchema,
      success: Schema.NullOr(profileSchema),
    }),
    HttpApiEndpoint.post("updateProfile", "/updateProfile", {
      payload: updateProfileInputSchema,
      success: profileSchema,
    }),
    HttpApiEndpoint.post("createResume", "/createResume", {
      payload: createResumeInputSchema,
      success: createResumeOutputSchema,
      error: ResumeAlreadyExists,
    }),
    HttpApiEndpoint.post("getResume", "/getResume", {
      payload: getResumeInputSchema,
      success: resumeSchema,
      error: ResumeNotFound,
    }),
    HttpApiEndpoint.post("listResumes", "/listResumes", {
      payload: listResumesInputSchema,
      success: listResumesOutputSchema,
    }),
    HttpApiEndpoint.post("deleteResume", "/deleteResume", {
      payload: resumeRefSchema,
      error: ResumeNotFound,
    }),
    HttpApiEndpoint.post("renameResume", "/renameResume", {
      payload: renameResumeInputSchema,
      error: ResumeNotFound,
    }),
    HttpApiEndpoint.post("createResumeVersion", "/createResumeVersion", {
      payload: createResumeVersionInputSchema,
      success: createResumeVersionOutputSchema,
      error: [ResumeNotFound, ResumeVersionAlreadyExists],
    }),
    HttpApiEndpoint.post("getResumeVersion", "/getResumeVersion", {
      payload: resumeVersionRefSchema,
      success: resumeVersionSchema,
      error: ResumeVersionNotFound,
    }),
    HttpApiEndpoint.post("enableGlobalMatching", "/enableGlobalMatching", {
      payload: resumeVersionRefSchema,
      error: ResumeVersionNotFound,
    }),
    HttpApiEndpoint.post("updateResumeVersion", "/updateResumeVersion", {
      payload: updateResumeVersionInputSchema,
      error: [ResumeVersionNotFound, ResumeVersionNotEditable],
    }),
    HttpApiEndpoint.post("setMatchingStopped", "/setMatchingStopped", {
      payload: setMatchingStoppedInputSchema,
      error: ResumeVersionNotFound,
    }),
    HttpApiEndpoint.post("deleteResumeVersion", "/deleteResumeVersion", {
      payload: resumeVersionRefSchema,
      error: [ResumeVersionNotFound, OriginalVersionNotDeletable],
    }),
    HttpApiEndpoint.post("renameResumeVersion", "/renameResumeVersion", {
      payload: renameResumeVersionInputSchema,
      error: ResumeVersionNotFound,
    }),
  )
  .prefix("/profile") {}

/** Global stored job postings. */
export class PostingsApi extends HttpApiGroup.make("postings")
  .add(
    HttpApiEndpoint.post("listLatestJobs", "/listLatestJobs", {
      success: listLatestJobsOutputSchema,
    }),
  )
  .prefix("/postings") {}

/**
 * Imports of job pages, index pages and submitted postings: each job is added to the user's job
 * list, analyzed and classified; and requested criterion assessments.
 */
export class PipelineApi extends HttpApiGroup.make("pipeline")
  .add(
    HttpApiEndpoint.post("startImport", "/startImport", {
      payload: startImportInputSchema,
      error: UnsupportedImportUrls,
    }),
    HttpApiEndpoint.post("importPostings", "/importPostings", {
      payload: importPostingsInputSchema,
      error: SupportedSiteImportUrls,
    }),
    HttpApiEndpoint.post("listImports", "/listImports", {
      payload: listImportsInputSchema,
      success: listImportsOutputSchema,
    }),
    HttpApiEndpoint.post("listImportPages", "/listImportPages", {
      payload: listImportPagesInputSchema,
      success: listImportPagesOutputSchema,
      error: ImportNotFound,
    }),
    HttpApiEndpoint.post("retryImport", "/retryImport", {
      payload: importRefSchema,
      error: ImportNotFound,
    }),
    HttpApiEndpoint.post("stopImport", "/stopImport", {
      payload: importRefSchema,
      error: ImportNotFound,
    }),
    HttpApiEndpoint.post("assessJobMatches", "/assessJobMatches", {
      payload: assessJobMatchesInputSchema,
      error: JobNotAssessable,
    }),
  )
  .prefix("/pipeline") {}

/** The user's job list (reads, triage, labels and artifacts) and matches. */
export class JobListApi extends HttpApiGroup.make("jobList")
  .add(
    HttpApiEndpoint.post("listLabels", "/listLabels", {
      payload: listLabelsInputSchema,
      success: listLabelsOutputSchema,
    }),
    HttpApiEndpoint.post("createLabel", "/createLabel", {
      payload: createLabelInputSchema,
      success: labelSchema,
      error: LabelAlreadyExists,
    }),
    HttpApiEndpoint.post("setJobLabel", "/setJobLabel", {
      payload: setJobLabelInputSchema,
      success: setJobLabelOutputSchema,
      error: [JobNotInJobList, LabelNotFound],
    }),
    HttpApiEndpoint.post("setJobSeen", "/setJobSeen", {
      payload: setJobSeenInputSchema,
      success: setJobSeenOutputSchema,
      error: JobNotInJobList,
    }),
    HttpApiEndpoint.post("setJobStage", "/setJobStage", {
      payload: setJobStageInputSchema,
      success: setJobStageOutputSchema,
      error: [JobNotInJobList, ResumeVersionNotFound],
    }),
    HttpApiEndpoint.post("setAppliedResumeVersion", "/setAppliedResumeVersion", {
      payload: setAppliedResumeVersionInputSchema,
      success: setAppliedResumeVersionOutputSchema,
      error: [JobNotInJobList, JobNotApplied, ResumeVersionNotFound],
    }),
    HttpApiEndpoint.post("setJobStarred", "/setJobStarred", {
      payload: setJobStarredInputSchema,
      success: setJobStarredOutputSchema,
      error: JobNotInJobList,
    }),
    HttpApiEndpoint.post("setJobArchived", "/setJobArchived", {
      payload: setJobArchivedInputSchema,
      success: setJobArchivedOutputSchema,
      error: JobNotInJobList,
    }),
    HttpApiEndpoint.post("setJobTrashed", "/setJobTrashed", {
      payload: setJobTrashedInputSchema,
      success: setJobTrashedOutputSchema,
      error: JobNotInJobList,
    }),
    HttpApiEndpoint.post("deleteJobs", "/deleteJobs", {
      payload: deleteJobsInputSchema,
      success: deleteJobsOutputSchema,
    }),
    HttpApiEndpoint.post("emptyTrash", "/emptyTrash", {
      payload: emptyTrashInputSchema,
      success: deleteJobsOutputSchema,
    }),
    HttpApiEndpoint.post("createArtifact", "/createArtifact", {
      payload: createArtifactInputSchema,
      success: artifactSchema,
      error: [JobNotInJobList, ArtifactAlreadyExists],
    }),
    HttpApiEndpoint.post("updateArtifact", "/updateArtifact", {
      payload: updateArtifactInputSchema,
      success: artifactSchema,
      error: ArtifactNotFound,
    }),
    HttpApiEndpoint.post("deleteArtifact", "/deleteArtifact", {
      payload: deleteArtifactInputSchema,
    }),
    HttpApiEndpoint.post("getJobEntry", "/getJobEntry", {
      payload: getJobInputSchema,
      success: jobEntryDetailSchema,
      error: JobNotInJobList,
    }),
    HttpApiEndpoint.post("getMatch", "/getMatch", {
      payload: getMatchInputSchema,
      success: resumeMatchSchema,
      error: MatchNotFound,
    }),
    HttpApiEndpoint.post("listJobEntries", "/listJobEntries", {
      payload: listJobEntriesInputSchema,
      success: listJobEntriesOutputSchema,
      error: JobListInvalidCursor,
    }),
  )
  .prefix("/job-list") {}

/** The user's notes: keyset pages of summaries, full reads and repeat-safe mutations. */
export class NotesApi extends HttpApiGroup.make("notes")
  .add(
    HttpApiEndpoint.post("listNotes", "/listNotes", {
      payload: listNotesInputSchema,
      success: listNotesOutputSchema,
      error: NotesInvalidCursor,
    }),
    HttpApiEndpoint.post("getNote", "/getNote", {
      payload: noteRefSchema,
      success: noteSchema,
      error: NoteNotFound,
    }),
    HttpApiEndpoint.post("createNote", "/createNote", {
      payload: createNoteInputSchema,
      success: noteSchema,
      error: NoteAlreadyExists,
    }),
    HttpApiEndpoint.post("updateNote", "/updateNote", {
      payload: updateNoteInputSchema,
      success: noteSchema,
      error: NoteNotFound,
    }),
    HttpApiEndpoint.post("setNoteTag", "/setNoteTag", {
      payload: setNoteTagInputSchema,
      success: noteSchema,
      error: NoteNotFound,
    }),
    HttpApiEndpoint.post("deleteNote", "/deleteNote", {
      payload: noteRefSchema,
      error: NoteNotFound,
    }),
  )
  .prefix("/notes") {}

/** Resume versions exported in the resume templates. */
export class ResumeExportApi extends HttpApiGroup.make("resumeExport")
  .add(
    HttpApiEndpoint.post("preview", "/preview", {
      payload: resumeExportInputSchema,
      success: Schema.Struct({ name: Schema.String, html: Schema.String }),
      error: [ResumeVersionNotFound, ResumeNotExportable],
    }),
    HttpApiEndpoint.post("pdf", "/pdf", {
      payload: resumeExportInputSchema,
      success: Schema.Struct({ name: Schema.String, pdf: Schema.Uint8ArrayFromBase64 }),
      error: [ResumeVersionNotFound, ResumeNotExportable],
    }),
    HttpApiEndpoint.post("markdownPdf", "/markdownPdf", {
      payload: markdownExportInputSchema,
      success: Schema.Struct({ name: Schema.String, pdf: Schema.Uint8ArrayFromBase64 }),
      error: ResumeNotExportable,
    }),
  )
  .prefix("/resume-export") {}

/** The backend HTTP API: serve it with `apiServerLayer`, call it through `HttpApiClient`. */
export class BackendApi extends HttpApi.make("backend").add(
  ProfileApi,
  PostingsApi,
  PipelineApi,
  JobListApi,
  NotesApi,
  ResumeExportApi,
) {}
