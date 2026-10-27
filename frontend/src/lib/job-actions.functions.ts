import { createServerFn } from "@tanstack/react-start"
import { Schema, Struct } from "effect"
import {
  setJobLabelInputSchema,
  setJobSeenInputSchema,
  setJobStageInputSchema,
  setJobStarredInputSchema,
  setJobHiddenInputSchema,
  setJobNoteInputSchema,
} from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** Sets shared label membership using the server-owned development identity. */
export const setJobLabel = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobLabelInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.setJobLabel({ ...data, userId: profileUserId })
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
    unwrap(
      await backendApi().handjob.setJobSeen({ ...data, userId: profileUserId })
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
    unwrap(
      await backendApi().handjob.setJobStage({ ...data, userId: profileUserId })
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
    unwrap(
      await backendApi().handjob.setJobStarred({
        ...data,
        userId: profileUserId,
      })
    )
  )

/** Hides or restores jobs of the development user's job list. */
export const setJobHidden = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setJobHiddenInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.setJobHidden({
        ...data,
        userId: profileUserId,
      })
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
    unwrap(
      await backendApi().handjob.setJobNote({ ...data, userId: profileUserId })
    )
  )
