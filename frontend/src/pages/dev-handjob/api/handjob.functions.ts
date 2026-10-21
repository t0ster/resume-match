import { createServerFn } from "@tanstack/react-start"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** The 100 latest stored jobs, newest posting first. */
export const listJobs = createServerFn({ method: "GET" }).handler(async () =>
  unwrap(await backendApi().jobProcessing.listJobs())
)

/** The development user's match of a resume and job; null until first matched. */
export const getMatch = createServerFn({ method: "GET" })
  .validator((data: { candidateId: string; jobId: string }) => data)
  .handler(async ({ data }) => {
    const result = await backendApi().jobProcessing.getMatch({
      userId: profileUserId,
      ...data,
    })
    if (result.status === "error" && result.error.code === "not_found") {
      return null
    }
    return unwrap(result)
  })

/** Starts matching one of the development user's resumes against a job. */
export const matchJob = createServerFn({ method: "POST" })
  .validator((data: { candidateId: string; jobId: string }) => data)
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().jobProcessing.matchJob({
        userId: profileUserId,
        ...data,
      })
    )
  )
