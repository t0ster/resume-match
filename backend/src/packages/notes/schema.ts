/**
 * Side-effect-free note contracts, shared by the service and HTTP clients. Note IDs are generated
 * by the browser, so creation is repeat-safe without an idempotency ledger.
 * @packageDocumentation
 */
import { Schema, Struct } from "effect";

import { userIdSchema } from "#lib/auth";

/** Browser-generated note ID; a UUID. */
export const noteIdSchema = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("NoteId"));

/** Browser-generated note ID. */
export type NoteId = typeof noteIdSchema.Type;

/** The fixed tag catalog; notes carry any subset of it. */
export const noteTagSchema = Schema.Literals(["work", "personal", "idea", "reading"]);

/** A catalog tag. */
export type NoteTag = typeof noteTagSchema.Type;

/** A note's tags: unique catalog tags, in catalog order. */
export const noteTagsSchema = Schema.Array(noteTagSchema).check(
  Schema.makeFilter(
    (tags) => tags.join() === noteTagSchema.literals.filter((tag) => tags.includes(tag)).join(),
    { expected: "unique tags in catalog order" },
  ),
);

/** Title: trimmed, 1..200 characters. */
export const noteTitleSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200));

/** Body: Markdown, 0..20000 characters. */
export const noteBodySchema = Schema.String.check(Schema.isMaxLength(20_000));

/** One live note, as the editor reads it. */
export const noteSchema = Schema.Struct({
  id: noteIdSchema,
  title: noteTitleSchema,
  body: noteBodySchema,
  tags: noteTagsSchema,
  createdAt: Schema.DateTimeUtc,
  updatedAt: Schema.DateTimeUtc,
  /** Server-assigned position; lists are ordered by it, newest created (highest) first. */
  seq: Schema.Int.check(Schema.isGreaterThan(0)),
  /** Row version, incremented by every change; the higher of two copies is newer. */
  version: Schema.Int.check(Schema.isGreaterThan(0)),
});

/** One live note. */
export type Note = typeof noteSchema.Type;

/** One note as a list shows it: `noteSchema` without `body` and `updatedAt`, plus `snippet`. */
export const noteSummarySchema = Schema.Struct({
  ...Struct.omit(noteSchema.fields, ["body", "updatedAt"]),
  snippet: Schema.String,
});

/** One note as a list shows it. */
export type NoteSummary = typeof noteSummarySchema.Type;

const SNIPPET_LENGTH = 160;

/**
 * The body as a list shows it: whitespace collapsed to single spaces, trimmed, first 160
 * characters. No Markdown parsing, so nothing is dropped and client and server agree. The only
 * definition.
 */
export const noteSnippet = (body: string): string =>
  body.replace(/\s+/g, " ").trim().slice(0, SNIPPET_LENGTH);

/** A note reduced to its summary; used by the store's writes and the client's optimistic rows. */
export const summarizeNote = (note: Note): NoteSummary => ({
  ...Struct.omit(note, ["body", "updatedAt"]),
  snippet: noteSnippet(note.body),
});

/** Which notes a list reads: all, or those carrying one tag. */
export const noteFilterSchema = Schema.Union([Schema.Literal("all"), noteTagSchema]);

/** Which notes a list reads. */
export type NoteFilter = typeof noteFilterSchema.Type;

/**
 * Opaque list position from a list output's `before` or `after`, tied to the filter it was read
 * with; still valid after its boundary note is deleted.
 */
export const noteCursorSchema = Schema.NonEmptyString.pipe(Schema.brand("NoteCursor"));

/** Opaque list position. */
export type NoteCursor = typeof noteCursorSchema.Type;

/**
 * One page of summaries, newest created first. `next` reads older notes after `cursor`,
 * `previous` newer ones before it; without a cursor, `next` starts at the newest note and
 * `previous` at the oldest.
 */
export const listNotesInputSchema = Schema.Struct({
  userId: userIdSchema,
  filter: noteFilterSchema,
  cursor: Schema.optional(noteCursorSchema),
  direction: Schema.Literals(["next", "previous"]),
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
});

/** Input of listNotes. */
export type ListNotesInput = typeof listNotesInputSchema.Type;

/**
 * A page, newest created first. `before` reads the newer notes above it, `after` the older notes
 * below it; each is null when nothing exists in that direction.
 */
export const listNotesOutputSchema = Schema.Struct({
  items: Schema.Array(noteSummarySchema),
  before: Schema.NullOr(noteCursorSchema),
  after: Schema.NullOr(noteCursorSchema),
});

/** Output of listNotes. */
export type ListNotesOutput = typeof listNotesOutputSchema.Type;

/** One of the user's notes. Input of getNote and deleteNote. */
export const noteRefSchema = Schema.Struct({
  userId: userIdSchema,
  id: noteIdSchema,
});

/** One of the user's notes. */
export type NoteRef = typeof noteRefSchema.Type;

/** A new note with a browser-generated ID; repeating it with the same title, body and tags is safe. */
export const createNoteInputSchema = Schema.Struct({
  userId: userIdSchema,
  ...Struct.pick(noteSchema.fields, ["id", "title", "body", "tags"]),
});

/** Input of createNote. */
export type CreateNoteInput = typeof createNoteInputSchema.Type;

/**
 * Replaces a note's title and body; a setter: a repeat with unchanged content keeps version and
 * updated time. Tags change through setNoteTag.
 */
export const updateNoteInputSchema = Schema.Struct({
  userId: userIdSchema,
  ...Struct.pick(noteSchema.fields, ["id", "title", "body"]),
});

/** Input of updateNote. */
export type UpdateNoteInput = typeof updateNoteInputSchema.Type;

/** Applies (`present: true`) or removes one catalog tag on a note; a setter, so repeats are safe. */
export const setNoteTagInputSchema = Schema.Struct({
  userId: userIdSchema,
  id: noteIdSchema,
  tag: noteTagSchema,
  present: Schema.Boolean,
});

/** Input of setNoteTag. */
export type SetNoteTagInput = typeof setNoteTagInputSchema.Type;

/** The note is absent, deleted or not the user's; these cases are indistinguishable. */
export class NoteNotFound extends Schema.TaggedError<NoteNotFound>()(
  "NoteNotFound",
  { id: noteIdSchema },
  { httpApiStatus: 404 },
) {}

/** The user already used the note ID, for a deleted note or other content. */
export class NoteAlreadyExists extends Schema.TaggedError<NoteAlreadyExists>()(
  "NoteAlreadyExists",
  { id: noteIdSchema },
  { httpApiStatus: 409 },
) {}

/** The cursor is malformed or was read with another filter. */
export class InvalidCursor extends Schema.TaggedError<InvalidCursor>()(
  "InvalidCursor",
  { cursor: Schema.String },
  { httpApiStatus: 400 },
) {}
