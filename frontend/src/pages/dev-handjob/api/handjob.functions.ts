import { createServerFn } from "@tanstack/react-start"
import { listJobEntriesInputSchema } from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** Complete job list for the development user's resume; unavailable resumes reject. */
export const listJobEntries = createServerFn({ method: "GET" })
  .validator(listJobEntriesInputSchema.omit({ userId: true }))
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.listJobEntries({
        ...data,
        userId: profileUserId,
      })
    )
  )

/** The 100 latest stored jobs, newest posting first. */
export const listLatestJobs = createServerFn({ method: "GET" }).handler(
  async () => unwrap(await backendApi().jobProcessing.listLatestJobs())
)

/** The development user's match of a resume and job; null until first matched. */
export const getMatch = createServerFn({ method: "GET" })
  .validator((data: { resumeId: string; jobId: string }) => data)
  .handler(async ({ data }) => {
    const result = await backendApi().handjob.getMatch({
      userId: profileUserId,
      ...data,
    })
    if (result.status === "error" && result.error.code === "not_found") {
      return null
    }
    return unwrap(result)
  })
