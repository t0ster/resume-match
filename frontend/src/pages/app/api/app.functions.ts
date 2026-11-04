import { createServerFn } from "@tanstack/react-start"
import { Effect, Schema, Struct } from "effect"
import {
  createLabelInputSchema,
  getMatchInputSchema,
  listJobEntriesInputSchema,
} from "@repo/backend/job-search/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"
import {
  toJobListItem,
  toResumePickerItem,
} from "#pages/app/api/app.mappers.ts"
import { toJobDetail } from "#pages/app/api/job-detail.mappers.ts"
import type { JobDetail, JobListItem } from "#pages/app/model/types.ts"

/** Reads the server-selected profile's labels; browser input cannot choose an owner. */
export const listLabels = createServerFn({ method: "GET" }).handler(async () =>
  callBackend((api) =>
    api.jobSearch.listLabels({ payload: { userId: profileUserId } })
  )
)

/** Creates a label for the server-selected profile, never a browser-supplied user. */
export const createLabel = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      createLabelInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.jobSearch.createLabel({ payload: { ...data, userId: profileUserId } })
    )
  )

/** The development user's resumes that are not deleted, oldest first. */
export const listResumes = createServerFn({ method: "GET" }).handler(async () =>
  (
    await callBackend((api) =>
      api.profile.listResumes({ payload: { userId: profileUserId } })
    )
  ).map(toResumePickerItem)
)

/**
 * One page of the development user's job list with every ready resume's matches, its total on
 * first pages and, when requested, its counts.
 */
export const listJobItems = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      listJobEntriesInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) => {
    const page = await callBackend((api) =>
      api.jobSearch.listJobEntries({
        payload: { ...data, userId: profileUserId },
      })
    )
    return { ...page, items: page.items.map(toJobListItem) }
  })

/**
 * One pane read: the job as a row and its detail with, when a resume is inspected, its match,
 * concurrently. Null when the job is not in the user's job list; a missing match reads as none.
 */
export const getJobDetail = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      getMatchInputSchema
        .mapFields(Struct.omit(["userId"]))
        .mapFields(Struct.mapPick(["resumeId"], Schema.optional))
    )
  )
  .handler(
    ({
      data: { resumeId, jobId },
    }): Promise<{ item: JobListItem; detail: JobDetail } | null> =>
      callBackend(({ jobSearch }) =>
        Effect.all(
          [
            jobSearch.getJob({ payload: { userId: profileUserId, jobId } }),
            resumeId === undefined
              ? Effect.succeed(null)
              : jobSearch
                  .getMatch({
                    payload: { userId: profileUserId, resumeId, jobId },
                  })
                  .pipe(
                    Effect.catchTag("MatchNotFound", () => Effect.succeed(null))
                  ),
          ],
          { concurrency: "unbounded" }
        ).pipe(
          Effect.map(([job, match]) => ({
            item: toJobListItem({ ...job, job }),
            detail: toJobDetail(job, match),
          })),
          Effect.catchTag("JobNotInJobList", () => Effect.succeed(null))
        )
      )
  )
