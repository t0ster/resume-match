import { createServerFn } from "@tanstack/react-start"
import { Effect, Schema, Struct } from "effect"
import { getMatchInputSchema } from "@repo/backend/handjob/schema"
import { recomputeMatchInputSchema } from "@repo/backend/job-processing/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** The 100 latest stored jobs, newest posting first. */
export const listLatestJobs = createServerFn({ method: "GET" }).handler(
  async () => callBackend((api) => api.jobProcessing.listLatestJobs())
)

/**
 * The development user's match of a resume and job, possibly processing or failed without
 * assessments; null when absent or inaccessible.
 */
export const getMatch = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      getMatchInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.handjob
        .getMatch({ payload: { userId: profileUserId, ...data } })
        .pipe(Effect.catchTag("MatchNotFound", () => Effect.succeed(null)))
    )
  )

/** Every job of the development user's job list, newest posting first; empty when none. */
export const listJobEntries = createServerFn({ method: "GET" }).handler(
  async () =>
    callBackend((api) =>
      api.handjob.listJobEntries({ payload: { userId: profileUserId } })
    )
)

/**
 * Starts matching a prepared job against only the selected resume owned by the development user.
 * The resume must be ready; stored results are computed again.
 */
export const recomputeMatch = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      recomputeMatchInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobProcessing.recomputeMatch({
        payload: { ...data, userId: profileUserId },
      })
    )
  )
