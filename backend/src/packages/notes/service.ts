export * as Notes from "./service";

import { Context, Effect, Layer } from "effect";

import { NotesStore } from "./lib/store";
import type * as NotesSchema from "./schema";

export interface Interface {
  /**
   * One page of the user's live note summaries in the filter, newest created first; empty for
   * unknown users. Fails on malformed cursors and cursors read with another filter.
   */
  readonly listNotes: (
    input: NotesSchema.ListNotesInput,
  ) => Effect.Effect<NotesSchema.ListNotesOutput, NotesSchema.InvalidCursor>;
  /** One live note of the user, with its full body. */
  readonly getNote: (
    input: NotesSchema.NoteRef,
  ) => Effect.Effect<NotesSchema.Note, NotesSchema.NoteNotFound>;
  /**
   * Creates a note. Repeating a creation with the same ID and content returns the existing note;
   * any other use of a taken ID fails.
   */
  readonly createNote: (
    input: NotesSchema.CreateNoteInput,
  ) => Effect.Effect<NotesSchema.Note, NotesSchema.NoteAlreadyExists>;
  /** Replaces a live note's title and body; repeats are safe; last write wins. */
  readonly updateNote: (
    input: NotesSchema.UpdateNoteInput,
  ) => Effect.Effect<NotesSchema.Note, NotesSchema.NoteNotFound>;
  /** Applies or removes one catalog tag on a live note; repeats are safe. */
  readonly setNoteTag: (
    input: NotesSchema.SetNoteTagInput,
  ) => Effect.Effect<NotesSchema.Note, NotesSchema.NoteNotFound>;
  /** Deletes one of the user's notes; deleting it again succeeds. */
  readonly deleteNote: (
    input: NotesSchema.NoteRef,
  ) => Effect.Effect<void, NotesSchema.NoteNotFound>;
}

/**
 * Notes: a user's notes with predefined tags, listed as keyset pages of summaries newest created
 * first, with repeat-safe mutations on browser-generated IDs. The reference list/detail feed.
 * Infrastructure failures are defects; callers see only the domain errors in `./schema`.
 */
export class Service extends Context.Service<Service, Interface>()("resume-match/notes/Notes") {}

/** Provides `Service` over `NotesStore`. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* NotesStore.Service;

    return Service.of({
      listNotes: Effect.fn("Notes.listNotes")((input) => store.listNotes(input)),
      getNote: Effect.fn("Notes.getNote")((input) => store.findNote(input)),
      createNote: Effect.fn("Notes.createNote")((input) => store.createNote(input)),
      updateNote: Effect.fn("Notes.updateNote")((input) => store.updateNote(input)),
      setNoteTag: Effect.fn("Notes.setNoteTag")((input) => store.saveNoteTag(input)),
      deleteNote: Effect.fn("Notes.deleteNote")((input) => store.softDeleteNote(input)),
    });
  }),
).pipe(Layer.provide(NotesStore.layer));
