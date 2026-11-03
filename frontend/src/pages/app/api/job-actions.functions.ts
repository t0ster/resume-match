import { createServerFn } from "@tanstack/react-start"
import { Schema, Struct } from "effect"
import {
  setJobLabelInputSchema,
  setJobSeenInputSchema,
  setJobStageInputSchema,
  setJobStarredInputSchema,
  setJobArchivedInputSchema,
  setJobTrashedInputSchema,
  deleteJobsInputSchema,
  setJobNoteInputSchema,
} from "@repo/backend/job-search/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** Sets shared label membership using the server-owned development identity. */
export const setJobLabel = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobLabelInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch.setJobLabel({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Marks jobs of the development user's job list seen or unseen. */
export const setJobSeen = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobSeenInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch.setJobSeen({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Sets stage on jobs of the development user's job list, including backend timestamp side effects. */
export const setJobStage = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobStageInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch.setJobStage({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Stars or unstars jobs of the development user's job list. */
export const setJobStarred = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobStarredInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch.setJobStarred({
        payload: {
          ...data,
          userId: profileUserId,
        },
      })
    )
  )

/** Archives or unarchives jobs of the development user's job list. */
export const setJobArchived = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobArchivedInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch.setJobArchived({
        payload: {
          ...data,
          userId: profileUserId,
        },
      })
    )
  )

/** Moves jobs to the trash or restores jobs of the development user's job list. */
export const setJobTrashed = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobTrashedInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch.setJobTrashed({
        payload: {
          ...data,
          userId: profileUserId,
        },
      })
    )
  )

/** Deletes trashed jobs of the development user's job list for good. */
export const deleteJobs = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      deleteJobsInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch.deleteJobs({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Deletes every job in the development user's trash for good. */
export const emptyTrash = createServerFn({ method: "POST" }).handler(async () =>
  callBackend((api) =>
    api.jobSearch.emptyTrash({ payload: { userId: profileUserId } })
  )
)

/** Saves the development user's private note on one job. */
export const setJobNote = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobNoteInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch.setJobNote({ payload: { ...data, userId: profileUserId } })
    )
  )
