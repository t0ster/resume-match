import { createServerFn } from "@tanstack/react-start"
import { Schema, Struct } from "effect"
import {
  createLabelInputSchema,
  getMatchInputSchema,
} from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"
import {
  toJobListItem,
  toResumePickerItem,
} from "#pages/app/api/app.mappers.ts"
import { toJobDetail } from "#pages/app/api/job-detail.mappers.ts"
import type { JobDetail } from "#pages/app/model/types.ts"

/** Reads the server-selected profile's labels; browser input cannot choose an owner. */
export const listLabels = createServerFn({ method: "GET" }).handler(async () =>
  unwrap(await backendApi().handjob.listLabels({ userId: profileUserId }))
)

/** Creates a label for the server-selected profile, never a browser-supplied user. */
export const createLabel = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      createLabelInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.createLabel({ ...data, userId: profileUserId })
    )
  )

/** The development user's resumes that are not deleted, oldest first. */
export const listResumes = createServerFn({ method: "GET" }).handler(async () =>
  unwrap(await backendApi().profile.listResumes({ userId: profileUserId })).map(
    toResumePickerItem
  )
)

/** The development user's job list with every resume's matches, newest posting first. */
export const listJobItems = createServerFn({ method: "GET" }).handler(
  async () =>
    unwrap(
      await backendApi().handjob.listJobEntries({ userId: profileUserId })
    ).map(toJobListItem)
)

/**
 * One pane read: the job and, when a resume is inspected, its match, concurrently. Null when the
 * job is not in the user's job list; a missing match reads as none.
 */
export const getJobDetail = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      getMatchInputSchema
        .mapFields(Struct.omit(["userId"]))
        .mapFields(Struct.mapPick(["resumeId"], Schema.optionalKey))
    )
  )
  .handler(async ({ data }): Promise<JobDetail | null> => {
    const handjob = backendApi().handjob
    const { resumeId, jobId } = data
    const [job, match] = await Promise.all([
      handjob.getJob({ userId: profileUserId, jobId }),
      resumeId === undefined
        ? undefined
        : handjob.getMatch({ userId: profileUserId, resumeId, jobId }),
    ])
    if (job.status === "error" && job.error.code === "not_found") return null
    const inspected =
      match === undefined ||
      (match.status === "error" && match.error.code === "not_found")
        ? null
        : unwrap(match)
    return toJobDetail(unwrap(job), inspected)
  })
