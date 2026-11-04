import { createServerFn } from "@tanstack/react-start"
import { Effect, Schema, Struct } from "effect"
import {
  getJobInputSchema,
  getMatchInputSchema,
  listJobEntriesInputSchema,
  recomputeMatchInputSchema,
} from "@repo/backend/job-search/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** The 100 latest stored jobs, newest posting first. */
export const listLatestJobs = createServerFn({ method: "GET" }).handler(
  async () => callBackend((api) => api.jobCatalog.listLatestJobs())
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
      api.jobSearch
        .getMatch({ payload: { userId: profileUserId, ...data } })
        .pipe(Effect.catchTag("MatchNotFound", () => Effect.succeed(null)))
    )
  )

/**
 * A page of every job of the development user's job list, trashed ones included, newest posting
 * first; the first page (no cursor) also reads counts.
 */
export const listJobEntries = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      listJobEntriesInputSchema.mapFields(Struct.pick(["cursor"]))
    )
  )
  .handler(async ({ data: { cursor } }) =>
    callBackend((api) =>
      api.jobSearch.listJobEntries({
        payload: {
          userId: profileUserId,
          folder: { kind: "any" },
          sort: "newest",
          ...(cursor !== undefined && { cursor }),
          limit: 50,
          counts: cursor === undefined,
        },
      })
    )
  )

/** One job of the development user's job list; null when not in it. */
export const getJob = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      getJobInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch
        .getJob({ payload: { userId: profileUserId, ...data } })
        .pipe(Effect.catchTag("JobNotInJobList", () => Effect.succeed(null)))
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
      api.jobSearch.recomputeMatch({
        payload: { ...data, userId: profileUserId },
      })
    )
  )
