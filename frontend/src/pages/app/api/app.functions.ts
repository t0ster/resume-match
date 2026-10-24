import { createServerFn } from "@tanstack/react-start"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"
import {
  toJobListItem,
  toResumePickerItem,
} from "#pages/app/api/app.mappers.ts"

/** The development user's resumes that are not deleted, oldest first. */
export const listResumes = createServerFn({ method: "GET" }).handler(async () =>
  unwrap(await backendApi().profile.listResumes({ userId: profileUserId })).map(
    toResumePickerItem
  )
)

/**
 * The job list of one of the development user's resumes, newest posting first; null when the
 * resume is missing, deleted or not the user's.
 */
export const listJobItems = createServerFn({ method: "GET" })
  .validator((data: { resumeId: string }) => data)
  .handler(async ({ data }) => {
    const result = await backendApi().handjob.listJobEntries({
      userId: profileUserId,
      resumeId: data.resumeId,
    })
    if (result.status === "error" && result.error.code === "not_found") {
      return null
    }
    return unwrap(result).map(toJobListItem)
  })
