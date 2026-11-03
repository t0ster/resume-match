/**
 * The backend HTTP API contract, shared by the server and its derived clients. Imports only
 * schemas and domain errors: no servers, database connections or environment variables.
 * Every operation is a POST to `/<group>/<operation>` with a JSON body.
 *
 * @packageDocumentation
 */
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import {
  createLabelInputSchema,
  getJobInputSchema,
  getJobOutputSchema,
  getMatchInputSchema,
  JobNotInJobList,
  labelSchema,
  LabelNotFound,
  listJobEntriesInputSchema,
  listJobEntriesOutputSchema,
  listLabelsInputSchema,
  listLabelsOutputSchema,
  matchSchema,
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
  setJobNoteInputSchema,
  setJobNoteOutputSchema,
  setJobSeenInputSchema,
  setJobSeenOutputSchema,
  setJobStageInputSchema,
  setJobStageOutputSchema,
  setJobStarredInputSchema,
  setJobStarredOutputSchema,
} from "#packages/handjob/schema";
import { listLatestJobsOutputSchema, prepareJobInputSchema } from "#packages/job-catalog/schema";
import {
  importUrlsInputSchema,
  importUrlsOutputSchema,
  JobNotPrepared,
  listImportsInputSchema,
  listImportsOutputSchema,
  recomputeMatchInputSchema,
} from "#packages/job-processing/schema";
import {
  createResumeInputSchema,
  createResumeOutputSchema,
  getProfileInputSchema,
  getResumeInputSchema,
  listResumesInputSchema,
  listResumesOutputSchema,
  profileSchema,
  ProfileNotFound,
  renameResumeInputSchema,
  ResumeAlreadyExists,
  ResumeNotFound,
  ResumeNotReady,
  resumeRefSchema,
  resumeSchema,
  updateProfileInputSchema,
} from "#packages/profile/schema";
import {
  createTodoInputSchema,
  InvalidCursor,
  listTodosInputSchema,
  listTodosOutputSchema,
  setTodoCompletedInputSchema,
  TodoAlreadyExists,
  TodoNotFound,
  todoRefSchema,
  todoSchema,
} from "#packages/todos/schema";

/** Profile-owned profiles and resumes; responses omit resume version IDs. */
export class ProfileApi extends HttpApiGroup.make("profile")
  .add(
    HttpApiEndpoint.post("getProfile", "/getProfile", {
      payload: getProfileInputSchema,
      success: profileSchema,
      error: ProfileNotFound,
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
  )
  .prefix("/profile") {}

/** Global stored jobs and their preparation by URL; preparation runs asynchronously after submission. */
export class JobCatalogApi extends HttpApiGroup.make("jobCatalog")
  .add(
    HttpApiEndpoint.post("listLatestJobs", "/listLatestJobs", {
      success: listLatestJobsOutputSchema,
    }),
    HttpApiEndpoint.post("prepareJob", "/prepareJob", {
      payload: prepareJobInputSchema,
    }),
  )
  .prefix("/job-catalog") {}

/** Job imports and matching; each runs asynchronously after submission. */
export class JobProcessingApi extends HttpApiGroup.make("jobProcessing")
  .add(
    HttpApiEndpoint.post("importUrls", "/importUrls", {
      payload: importUrlsInputSchema,
      success: importUrlsOutputSchema,
    }),
    HttpApiEndpoint.post("listImports", "/listImports", {
      payload: listImportsInputSchema,
      success: listImportsOutputSchema,
    }),
    HttpApiEndpoint.post("recomputeMatch", "/recomputeMatch", {
      payload: recomputeMatchInputSchema,
      error: [ResumeNotFound, ResumeNotReady, JobNotPrepared],
    }),
  )
  .prefix("/job-processing") {}

/** The profile's shared job list: reads, triage and labels. */
export class HandjobApi extends HttpApiGroup.make("handjob")
  .add(
    HttpApiEndpoint.post("listLabels", "/listLabels", {
      payload: listLabelsInputSchema,
      success: listLabelsOutputSchema,
    }),
    HttpApiEndpoint.post("createLabel", "/createLabel", {
      payload: createLabelInputSchema,
      success: labelSchema,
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
      error: JobNotInJobList,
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
    HttpApiEndpoint.post("setJobNote", "/setJobNote", {
      payload: setJobNoteInputSchema,
      success: setJobNoteOutputSchema,
      error: JobNotInJobList,
    }),
    HttpApiEndpoint.post("getJob", "/getJob", {
      payload: getJobInputSchema,
      success: getJobOutputSchema,
      error: JobNotInJobList,
    }),
    HttpApiEndpoint.post("getMatch", "/getMatch", {
      payload: getMatchInputSchema,
      success: matchSchema,
      error: MatchNotFound,
    }),
    HttpApiEndpoint.post("listJobEntries", "/listJobEntries", {
      payload: listJobEntriesInputSchema,
      success: listJobEntriesOutputSchema,
    }),
  )
  .prefix("/handjob") {}

/** The user's todos: keyset pages and repeat-safe mutations on browser-generated IDs. */
export class TodosApi extends HttpApiGroup.make("todos")
  .add(
    HttpApiEndpoint.post("listTodos", "/listTodos", {
      payload: listTodosInputSchema,
      success: listTodosOutputSchema,
      error: InvalidCursor,
    }),
    HttpApiEndpoint.post("createTodo", "/createTodo", {
      payload: createTodoInputSchema,
      success: todoSchema,
      error: TodoAlreadyExists,
    }),
    HttpApiEndpoint.post("setTodoCompleted", "/setTodoCompleted", {
      payload: setTodoCompletedInputSchema,
      success: todoSchema,
      error: TodoNotFound,
    }),
    HttpApiEndpoint.post("deleteTodo", "/deleteTodo", {
      payload: todoRefSchema,
      error: TodoNotFound,
    }),
  )
  .prefix("/todos") {}

/** The backend HTTP API: serve it with `apiServerLayer`, call it through `HttpApiClient`. */
export class BackendApi extends HttpApi.make("backend").add(
  ProfileApi,
  JobCatalogApi,
  JobProcessingApi,
  HandjobApi,
  TodosApi,
) {}
