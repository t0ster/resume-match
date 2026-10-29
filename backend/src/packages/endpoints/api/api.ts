/**
 * The backend HTTP API contract, shared by the server and its derived clients. Imports only
 * schemas and domain errors: no servers, database connections or environment variables.
 * Every operation is a POST to `/<group>/<operation>` with a JSON body.
 *
 * @packageDocumentation
 */
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiMiddleware,
} from "effect/http-api";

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
  setJobHiddenInputSchema,
  setJobHiddenOutputSchema,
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
import {
  importUrlsInputSchema,
  importUrlsOutputSchema,
  JobNotPrepared,
  listImportsInputSchema,
  listImportsOutputSchema,
  listLatestJobsOutputSchema,
  matchJobInputSchema,
  prepareJobInputSchema,
} from "#packages/job-processing/schema";
import {
  createResumeInputSchema,
  createResumeOutputSchema,
  deleteResumeOutputSchema,
  getProfileInputSchema,
  getResumeInputSchema,
  listResumesInputSchema,
  listResumesOutputSchema,
  profileSchema,
  ProfileNotFound,
  ResumeAlreadyExists,
  ResumeNotFound,
  ResumeNotReady,
  resumeRefSchema,
  resumeSchema,
  updateProfileInputSchema,
} from "#packages/profile/schema";

/**
 * Infrastructure failures, raised as defects by services: 503 when retrying may succeed,
 * otherwise 500. Responses are empty, so SQL and private input never reach callers.
 */
export class InfrastructureFailures extends HttpApiMiddleware.Service<InfrastructureFailures>()(
  "resume-match/endpoints/api/InfrastructureFailures",
  { error: [HttpApiError.ServiceUnavailable, HttpApiError.InternalServerError] },
) {}

/** Profiles and their resumes. Resume versions stay internal. */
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
      success: deleteResumeOutputSchema,
      error: ResumeNotFound,
    }),
  )
  .prefix("/profile") {}

/** Job imports, preparation and matching; each runs asynchronously after submission. */
export class JobProcessingApi extends HttpApiGroup.make("jobProcessing")
  .add(
    HttpApiEndpoint.post("listLatestJobs", "/listLatestJobs", {
      success: listLatestJobsOutputSchema,
    }),
    HttpApiEndpoint.post("importUrls", "/importUrls", {
      payload: importUrlsInputSchema,
      success: importUrlsOutputSchema,
    }),
    HttpApiEndpoint.post("listImports", "/listImports", {
      payload: listImportsInputSchema,
      success: listImportsOutputSchema,
    }),
    HttpApiEndpoint.post("matchJob", "/matchJob", {
      payload: matchJobInputSchema,
      error: [ResumeNotFound, ResumeNotReady, JobNotPrepared],
    }),
    HttpApiEndpoint.post("prepareJob", "/prepareJob", {
      payload: prepareJobInputSchema,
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
    HttpApiEndpoint.post("setJobHidden", "/setJobHidden", {
      payload: setJobHiddenInputSchema,
      success: setJobHiddenOutputSchema,
      error: JobNotInJobList,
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

/** The backend HTTP API: serve it with `apiServerLayer`, call it through `HttpApiClient`. */
export class BackendApi extends HttpApi.make("backend")
  .add(ProfileApi, JobProcessingApi, HandjobApi)
  .middleware(InfrastructureFailures) {}
