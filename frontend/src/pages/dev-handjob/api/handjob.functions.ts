import { createServerFn } from "@tanstack/react-start"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** The 100 latest stored jobs, newest posting first. */
export const listLatestJobs = createServerFn({ method: "GET" }).handler(
  async () => unwrap(await backendApi().jobProcessing.listLatestJobs())
)

/** The development user's match of a resume variant and job; null until first matched. */
export const getMatch = createServerFn({ method: "GET" })
  .validator((data: { variantId: string; jobId: string }) => data)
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
