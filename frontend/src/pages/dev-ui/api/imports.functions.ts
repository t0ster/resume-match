import { createServerFn } from "@tanstack/react-start"
import { Effect, Schema, Struct } from "effect"
import {
  importRefSchema,
  listImportPagesInputSchema,
  startImportInputSchema,
} from "@repo/backend/pipeline/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** Imports listed, newest first. */
const importsLimit = 20

/** Pages read per expander page. */
const pagesLimit = 20

/**
 * Starts importing job and index pages for the development user. Retries of one submission
 * reuse importId. Returns the submitted URLs the server does not support; then nothing was
 * imported.
 */
export const startImport = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      startImportInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.pipeline
        .startImport({ payload: { ...data, userId: profileUserId } })
        .pipe(
          Effect.as({ unsupportedUrls: [] as ReadonlyArray<string> }),
          Effect.catchTag("UnsupportedImportUrls", ({ urls }) =>
            Effect.succeed({ unsupportedUrls: urls })
          )
        )
    )
  )

/** The development user's newest imports with their seeds and counts. */
export const listImports = createServerFn({ method: "GET" }).handler(async () =>
  callBackend((api) =>
    api.pipeline.listImports({
      payload: { userId: profileUserId, limit: importsLimit },
    })
  )
)

/** A page of the pages found from one seed of an import, in discovery order. */
export const listImportPages = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      listImportPagesInputSchema.mapFields(
        Struct.pick(["importId", "seedKey", "cursor"])
      )
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.pipeline.listImportPages({
        payload: { ...data, userId: profileUserId, limit: pagesLimit },
      })
    )
  )

/** Queues an import's failed pages again. */
export const retryImport = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      importRefSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.pipeline.retryImport({
        payload: { ...data, userId: profileUserId },
      })
    )
  )

/** Stops an import: its queued pages fail "Import stopped". */
export const stopImport = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      importRefSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.pipeline.stopImport({
        payload: { ...data, userId: profileUserId },
      })
    )
  )
