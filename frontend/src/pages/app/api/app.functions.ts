import { createServerFn } from "@tanstack/react-start"
import { getJobInputSchema } from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"
import {
  toJobListItem,
  toResumePickerItem,
} from "#pages/app/api/app.mappers.ts"
import { toJobDetail } from "#pages/app/api/job-detail.mappers.ts"
import type { JobDetail } from "#pages/app/model/types.ts"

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

/** One pane read: job and match concurrently; null for missing or inaccessible entries. */
export const getJobDetail = createServerFn({ method: "GET" })
  .validator((data: unknown) =>
    getJobInputSchema.omit({ userId: true }).parse(data)
  )
  .handler(async ({ data }): Promise<JobDetail | null> => {
    const handjob = backendApi().handjob
    const input = { ...data, userId: profileUserId }
    const [job, match] = await Promise.all([
      handjob.getJob(input),
      handjob.getMatch(input),
    ])
    if (
      (job.status === "error" && job.error.code === "not_found") ||
      (match.status === "error" && match.error.code === "not_found")
    )
      return null
    return toJobDetail(unwrap(job), unwrap(match))
  })
