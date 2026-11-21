import { createServerFn } from "@tanstack/react-start"
import { Effect, Schema, Struct } from "effect"
import {
  createLabelInputSchema,
  getJobInputSchema,
  getMatchInputSchema,
  listJobEntriesInputSchema,
} from "@repo/backend/job-list/schema"
import {
  createResumeVersionInputSchema,
  renameResumeVersionInputSchema,
  resumeVersionRefSchema,
  setMatchingStoppedInputSchema,
  updateResumeVersionInputSchema,
} from "@repo/backend/profile/schema"
import {
  resumeExportInputSchema,
  type ResumeNotExportable,
} from "@repo/backend/resume-export/schema"
import { assessJobMatchesInputSchema } from "@repo/backend/pipeline/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"
import {
  toJobListItem,
  toResumePickerItem,
} from "#pages/app/api/app.mappers.ts"
import { toJobDetailFacts } from "#pages/app/api/job-detail.mappers.ts"
import type { JobDetailFacts, JobListItem } from "#pages/app/model/types.ts"

/** Reads the server-selected profile's labels; browser input cannot choose an owner. */
export const listLabels = createServerFn({ method: "GET" }).handler(async () =>
  callBackend((api) =>
    api.jobList.listLabels({ payload: { userId: profileUserId } })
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
      api.jobList.createLabel({ payload: { ...data, userId: profileUserId } })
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
      api.jobList.listJobEntries({
        payload: { ...data, userId: profileUserId },
      })
    )
    return { ...page, items: page.items.map(toJobListItem) }
  })

/**
 * The open job's read, independent of the inspected version: the job as a row and its pane facts.
 * Null when the job is not in the user's job list.
 */
export const getJobDetail = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      getJobInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(
    ({
      data: { jobId },
    }): Promise<{ item: JobListItem; detail: JobDetailFacts } | null> =>
      callBackend(({ jobList }) =>
        jobList.getJobEntry({ payload: { userId: profileUserId, jobId } }).pipe(
          Effect.map((job) => ({
            item: toJobListItem(job),
            detail: toJobDetailFacts(job),
          })),
          Effect.catchTag("JobNotInJobList", () => Effect.succeed(null))
        )
      )
  )

/** One version's match of the open job; null when absent or inaccessible. */
export const getJobMatch = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      getMatchInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(({ data }) =>
    callBackend(({ jobList }) =>
      jobList
        .getMatch({ payload: { ...data, userId: profileUserId } })
        .pipe(Effect.catchTag("MatchNotFound", () => Effect.succeed(null)))
    )
  )

/**
 * Requests criterion assessments of every version of the development user's resume in scope for
 * the job; false when the job cannot be assessed (e.g. trashed or archived).
 */
export const assessJobMatches = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      assessJobMatchesInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(({ data }) =>
    callBackend(({ pipeline }) =>
      pipeline
        .assessJobMatches({ payload: { ...data, userId: profileUserId } })
        .pipe(
          Effect.as(true),
          Effect.catchTag("JobNotAssessable", () => Effect.succeed(false))
        )
    )
  )

/** One of the development user's resume versions, with its lines once ready; null when absent. */
export const getResumeVersion = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      resumeVersionRefSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(({ data }) =>
    callBackend(({ profile }) =>
      profile
        .getResumeVersion({ payload: { ...data, userId: profileUserId } })
        .pipe(
          Effect.catchTag("ResumeVersionNotFound", () => Effect.succeed(null))
        )
    )
  )

/** Renames one of the development user's resume versions; its text stays immutable. */
export const renameResumeVersion = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      renameResumeVersionInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.profile.renameResumeVersion({
        payload: { ...data, userId: profileUserId },
      })
    )
  )

/** Expected export refusal: the version's content does not fit the resume template. */
const notExportable = ({
  missingFields,
  unsupportedSections,
}: ResumeNotExportable) =>
  Effect.succeed({
    _tag: "ResumeNotExportable" as const,
    missingFields,
    unsupportedSections,
  })

/** Renders one of the development user's resume versions as a self-contained HTML page. */
export const previewResumeVersion = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      resumeExportInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(({ data }) =>
    callBackend(({ resumeExport }) =>
      resumeExport
        .preview({ payload: { ...data, userId: profileUserId } })
        .pipe(
          Effect.map((preview) => ({ _tag: "Ok" as const, ...preview })),
          Effect.catchTag("ResumeNotExportable", notExportable)
        )
    )
  )

/** Renders one of the development user's resume versions as a PDF. */
export const exportResumeVersionPdf = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      resumeExportInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(({ data }) =>
    callBackend(({ resumeExport }) =>
      resumeExport.pdf({ payload: { ...data, userId: profileUserId } }).pipe(
        Effect.map((pdf) => ({ _tag: "Ok" as const, ...pdf })),
        Effect.catchTag("ResumeNotExportable", notExportable)
      )
    )
  )

/** The API's limit on a resume's Markdown. */
const maxResumeBytes = 10 * 1024 * 1024

/** A Markdown version creation without its user, which the server supplies. */
const createResumeVersionInput = createResumeVersionInputSchema.mapFields(
  Struct.omit(["userId"])
)

/**
 * Saves edited Markdown as a new version of one of the development user's resumes; the API
 * records the resume's original as its parent. Retries of one save reuse requestId. Expected
 * rejections come back as their tag so the editor can explain them.
 */
export const createResumeVersion = createServerFn({ method: "POST" })
  .validator((data: typeof createResumeVersionInput.Encoded) => {
    if (
      "markdown" in data.source &&
      Buffer.byteLength(data.source.markdown, "utf8") > maxResumeBytes
    )
      throw new Error("Resume Markdown must be no larger than 10 MB.")
    return Schema.decodeUnknownSync(createResumeVersionInput)(data)
  })
  .handler(({ data }) =>
    callBackend(({ profile }) =>
      profile
        .createResumeVersion({ payload: { ...data, userId: profileUserId } })
        .pipe(
          Effect.map(({ resumeVersionId }) => ({
            ok: true as const,
            resumeVersionId,
          })),
          Effect.catchTags({
            ResumeNotFound: ({ _tag }) =>
              Effect.succeed({ ok: false as const, error: _tag }),
            ResumeVersionAlreadyExists: ({ _tag }) =>
              Effect.succeed({ ok: false as const, error: _tag }),
          })
        )
    )
  )

/**
 * Saves an export-only version of one of the development user's resumes in place; with
 * `nonMatchable: false` it also becomes matchable (one-way). Expected rejections come back as
 * their tag so the editor can explain them.
 */
export const updateResumeVersion = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      updateResumeVersionInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(({ data }) =>
    callBackend(({ profile }) =>
      profile
        .updateResumeVersion({ payload: { ...data, userId: profileUserId } })
        .pipe(
          Effect.as({ ok: true as const }),
          Effect.catchTags({
            ResumeVersionNotFound: ({ _tag }) =>
              Effect.succeed({ ok: false as const, error: _tag }),
            ResumeVersionNotEditable: ({ _tag }) =>
              Effect.succeed({ ok: false as const, error: _tag }),
          })
        )
    )
  )

/**
 * Soft-deletes one of the development user's derived versions with its matches; already deleted
 * ones succeed. The original is refused with its tag.
 */
export const deleteResumeVersion = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      resumeVersionRefSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(({ data }) =>
    callBackend(({ profile }) =>
      profile
        .deleteResumeVersion({ payload: { ...data, userId: profileUserId } })
        .pipe(
          Effect.as({ ok: true as const }),
          Effect.catchTags({
            ResumeVersionNotFound: ({ _tag }) =>
              Effect.succeed({ ok: false as const, error: _tag }),
            OriginalVersionNotDeletable: ({ _tag }) =>
              Effect.succeed({ ok: false as const, error: _tag }),
          })
        )
    )
  )

/** Stops a version's matching, keeping its matches, or resumes it. */
export const setMatchingStopped = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setMatchingStoppedInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(({ data }) =>
    callBackend(({ profile }) =>
      profile.setMatchingStopped({
        payload: { ...data, userId: profileUserId },
      })
    )
  )

/** Enables matching against all imported jobs, including future imports. */
export const enableGlobalMatching = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      resumeVersionRefSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(({ data }) =>
    callBackend(({ profile }) =>
      profile.enableGlobalMatching({
        payload: { ...data, userId: profileUserId },
      })
    )
  )
