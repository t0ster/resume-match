import { createServerFn } from "@tanstack/react-start"
import {
  matchJobInputSchema,
  type MatchJobInput,
} from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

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

/** Every job of the development user's resume, newest posting first; empty when none. */
export const listJobEntries = createServerFn({ method: "GET" })
  .validator((data: { resumeId: string }) => data)
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.listJobEntries({
        userId: profileUserId,
        ...data,
      })
    )
  )

/**
 * Starts matching a prepared job against only the selected resume owned by the development user.
 * The resume must be ready; stored results are computed again.
 */
export const matchJob = createServerFn({ method: "POST" })
  .validator((data: Omit<MatchJobInput, "userId">) =>
    matchJobInputSchema.omit({ userId: true }).parse(data)
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().jobProcessing.matchJob({
        ...data,
        userId: profileUserId,
      })
    )
  )
