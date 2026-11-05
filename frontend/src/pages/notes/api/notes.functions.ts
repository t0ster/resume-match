/**
 * Server functions over `callBackend`; each adds the development user (`profileUserId`), so the
 * browser never chooses the user. Reads pass the request signal for cancellation. Mutation domain
 * errors are not caught: they are defects at page level.
 */
import { createServerFn } from "@tanstack/react-start"
import { getRequest } from "@tanstack/react-start/server"
import { Effect, Schema, Struct } from "effect"
import {
  createNoteInputSchema,
  listNotesInputSchema,
  noteRefSchema,
  setNoteTagInputSchema,
  updateNoteInputSchema,
} from "@repo/backend/notes/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

const noteRefInput = Schema.toStandardSchemaV1(
  noteRefSchema.mapFields(Struct.omit(["userId"]))
)

/** One page of the user's note summaries; aborting the request cancels the backend call. */
export const listNotes = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      listNotesInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend(
      (api) =>
        api.notes.listNotes({ payload: { ...data, userId: profileUserId } }),
      { signal: getRequest().signal }
    )
  )

/** One note with its body; null when absent or deleted. */
export const getNote = createServerFn({ method: "GET" })
  .validator(noteRefInput)
  .handler(async ({ data }) =>
    callBackend(
      (api) =>
        api.notes
          .getNote({ payload: { ...data, userId: profileUserId } })
          .pipe(Effect.catchTag("NoteNotFound", () => Effect.succeed(null))),
      { signal: getRequest().signal }
    )
  )

/** Creates a note with a browser-generated ID; same-content repeats are safe. */
export const createNote = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      createNoteInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.notes.createNote({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Replaces a note's title and body. */
export const updateNote = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      updateNoteInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.notes.updateNote({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Applies or removes one tag on a note. */
export const setNoteTag = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setNoteTagInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.notes.setNoteTag({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Deletes a note; repeats are safe. */
export const deleteNote = createServerFn({ method: "POST" })
  .validator(noteRefInput)
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.notes.deleteNote({ payload: { ...data, userId: profileUserId } })
    )
  )
