import { createServerFn } from "@tanstack/react-start"
import { Schema, Struct, Tuple } from "effect"
import {
  createArtifactInputSchema,
  deleteArtifactInputSchema,
  setAppliedResumeVersionInputSchema,
  setJobLabelInputSchema,
  setJobSeenInputSchema,
  setJobStageInputSchema,
  setJobStarredInputSchema,
  setJobArchivedInputSchema,
  setJobTrashedInputSchema,
  deleteJobsInputSchema,
  updateArtifactInputSchema,
} from "@repo/backend/job-list/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** Drops `userId` from a struct schema; server functions supply the development identity. */
interface OmitUserId extends Struct.Lambda {
  <TFields extends Schema.Struct.Fields>(
    struct: Schema.Struct<TFields>
  ): Schema.Struct<Struct.Simplify<Omit<TFields, "userId">>>
  readonly "~lambda.out": this["~lambda.in"] extends Schema.Struct<
    infer TFields extends Schema.Struct.Fields
  >
    ? Schema.Struct<Struct.Simplify<Omit<TFields, "userId">>>
    : never
}

const omitUserId = Struct.lambda<OmitUserId>((struct) =>
  struct.mapFields(Struct.omit(["userId"]))
)

/** Sets shared label membership using the server-owned development identity. */
export const setJobLabel = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobLabelInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobList.setJobLabel({ payload: { ...data, userId: profileUserId } })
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
      api.jobList.setJobSeen({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Sets stage on jobs of the development user's job list, including backend timestamp side effects. */
export const setJobStage = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobStageInputSchema.mapMembers(Tuple.map(omitUserId))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobList.setJobStage({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Records or clears the resume version one applied job of the development user was applied with. */
export const setAppliedResumeVersion = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setAppliedResumeVersionInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobList.setAppliedResumeVersion({
        payload: { ...data, userId: profileUserId },
      })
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
      api.jobList.setJobStarred({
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
      api.jobList.setJobArchived({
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
      api.jobList.setJobTrashed({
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
      api.jobList.deleteJobs({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Deletes every job in the development user's trash for good. */
export const emptyTrash = createServerFn({ method: "POST" }).handler(async () =>
  callBackend((api) =>
    api.jobList.emptyTrash({ payload: { userId: profileUserId } })
  )
)

/** Adds an artifact to one job of the development user's job list; repeats are safe. */
export const createArtifact = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      createArtifactInputSchema.mapMembers(Tuple.map(omitUserId))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobList.createArtifact({
        payload: { ...data, userId: profileUserId },
      })
    )
  )

/** Replaces one of the development user's artifacts; repeats are safe. */
export const updateArtifact = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      updateArtifactInputSchema.mapMembers(Tuple.map(omitUserId))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobList.updateArtifact({
        payload: { ...data, userId: profileUserId },
      })
    )
  )

/** Deletes one of the development user's artifacts for good; repeats succeed. */
export const deleteArtifact = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      deleteArtifactInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobList.deleteArtifact({
        payload: { ...data, userId: profileUserId },
      })
    )
  )
