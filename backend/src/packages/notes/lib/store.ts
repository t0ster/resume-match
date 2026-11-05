export * as NotesStore from "./store";

import { and, asc, desc, eq, gt, inArray, isNull, lt, type SQL, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import { Database, isDatabaseError } from "#packages/db/service";

import {
  type CreateNoteInput,
  InvalidCursor,
  type ListNotesInput,
  type ListNotesOutput,
  type Note,
  NoteAlreadyExists,
  type NoteCursor,
  type NoteFilter,
  type NoteId,
  NoteNotFound,
  type NoteRef,
  type NoteTag,
  type SetNoteTagInput,
  type UpdateNoteInput,
  noteCursorSchema,
  noteSchema,
  noteSnippet,
  noteSummarySchema,
  noteTagSchema,
} from "../schema";
import { notes, noteTags } from "./tables";

export interface Interface {
  /** Keyset page by descending seq; `all` reads notes, a tag reads note_tags joined to notes; never OFFSET. */
  readonly listNotes: (input: ListNotesInput) => Effect.Effect<ListNotesOutput, InvalidCursor>;
  /** One live note with its body. */
  readonly findNote: (input: NoteRef) => Effect.Effect<Note, NoteNotFound>;
  /** Inserts the note and its tag rows in one transaction; same-content repeats return it. */
  readonly createNote: (input: CreateNoteInput) => Effect.Effect<Note, NoteAlreadyExists>;
  /** Replaces title, body and snippet; bumps version and updated_at only when content changed. */
  readonly updateNote: (input: UpdateNoteInput) => Effect.Effect<Note, NoteNotFound>;
  /** Inserts or deletes one tag row, bumps version and updated_at, in one transaction; no-op repeats keep the version. */
  readonly saveNoteTag: (input: SetNoteTagInput) => Effect.Effect<Note, NoteNotFound>;
  /** Soft-deletes the note and deletes its tag rows in one transaction; repeats keep the first time. */
  readonly softDeleteNote: (input: NoteRef) => Effect.Effect<void, NoteNotFound>;
}

/**
 * Note persistence. Every query is scoped to the caller's user and to live rows (except deletion
 * and creation's ID check). Page and boundaries read one snapshot. Writes to one note (update,
 * tag, delete) lock its row first, so they serialize. Snippets come from `noteSnippet` on write.
 * DB failures are defects. SQL shapes and cursor encoding stay private.
 */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/notes/NotesStore",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;
    type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

    const summaryColumns = {
      id: notes.id,
      title: notes.title,
      snippet: notes.snippet,
      seq: notes.seq,
      version: notes.version,
      createdAt: notes.createdAt,
    };
    const noteColumns = {
      ...summaryColumns,
      body: notes.body,
      updatedAt: notes.updatedAt,
    };

    /** The user's live note; matches the primary key. */
    const liveNote = (userId: string, id: NoteId) =>
      and(eq(notes.userId, userId), eq(notes.id, id), isNull(notes.deletedAt));

    /**
     * The rows a filter pages over and their seq column: live notes (partial index) or one tag's
     * rows (`note_tags_user_tag_seq_idx`); tag rows exist only for live notes.
     */
    const source = (userId: string, filter: NoteFilter) =>
      filter === "all"
        ? {
            table: notes,
            seq: notes.seq,
            where: (more: SQL) => and(eq(notes.userId, userId), isNull(notes.deletedAt), more),
          }
        : {
            table: noteTags,
            seq: noteTags.noteSeq,
            where: (more: SQL) => and(eq(noteTags.userId, userId), eq(noteTags.tag, filter), more),
          };

    /** The notes' tags in catalog order, by note ID. */
    const tagsOf = Effect.fnUntraced(function* (
      tx: Transaction,
      userId: string,
      ids: ReadonlyArray<string>,
    ) {
      const rows = ids.length
        ? yield* tx
            .select({ noteId: noteTags.noteId, tag: noteTags.tag })
            .from(noteTags)
            .where(and(eq(noteTags.userId, userId), inArray(noteTags.noteId, [...ids])))
        : [];
      const byNote = Map.groupBy(rows, (row) => row.noteId);
      return (id: string) => inCatalogOrder((byNote.get(id) ?? []).map((row) => row.tag));
    });

    /** A note row with its tags, decoded with the owner's schema. */
    const withTags = (tx: Transaction, userId: string, row: NoteRow) =>
      tagsOf(tx, userId, [row.id]).pipe(Effect.flatMap((tags) => toNote(row, tags(row.id))));

    /** Locks one live note of the user for a write. */
    const lockLive = (tx: Transaction, userId: string, id: NoteId) =>
      tx
        .select(noteColumns)
        .from(notes)
        .where(liveNote(userId, id))
        .for("update")
        .pipe(
          Effect.flatMap(([row]) =>
            row ? Effect.succeed(row) : Effect.fail(new NoteNotFound({ id })),
          ),
        );

    return Service.of({
      listNotes: Effect.fn("listNotes")(function* ({ userId, filter, cursor, direction, limit }) {
        // Exclusive boundary seq: `next` reads below it, `previous` above it.
        const boundary =
          cursor === undefined
            ? direction === "next"
              ? Number.MAX_SAFE_INTEGER
              : 0
            : yield* decodeCursor(cursor, filter);
        const from = source(userId, filter);
        // Ordered by seq so the planner walks the index instead of scanning and sorting.
        const exists = (tx: Transaction, more: SQL, order: SQL) =>
          tx
            .select({ one: sql<number>`1` })
            .from(from.table)
            .where(from.where(more))
            .orderBy(order)
            .limit(1)
            .pipe(Effect.map((rows) => rows.length > 0));
        // Repeatable read: the page and its boundaries come from one snapshot, so a creation
        // committing meanwhile cannot leave `before`/`after` inconsistent with the items.
        const { items, hasNewer, hasOlder, top, bottom } = yield* db
          .transaction(
            (tx) =>
              Effect.gen(function* () {
                const range =
                  direction === "next" ? lt(from.seq, boundary) : gt(from.seq, boundary);
                const order = direction === "next" ? desc(from.seq) : asc(from.seq);
                const rows = yield* filter === "all"
                  ? tx
                      .select(summaryColumns)
                      .from(notes)
                      .where(from.where(range))
                      .orderBy(order)
                      .limit(limit)
                  : tx
                      .select(summaryColumns)
                      .from(noteTags)
                      .innerJoin(
                        notes,
                        and(eq(notes.userId, noteTags.userId), eq(notes.id, noteTags.noteId)),
                      )
                      .where(from.where(range))
                      .orderBy(order)
                      .limit(limit);
                if (direction === "previous") rows.reverse();
                const tags = yield* tagsOf(
                  tx,
                  userId,
                  rows.map((row) => row.id),
                );
                // An empty page has no rows of its own: its edges are the boundary itself.
                const top = rows[0]?.seq ?? (direction === "next" ? boundary - 1 : boundary);
                const bottom = rows.at(-1)?.seq ?? (direction === "next" ? boundary : boundary + 1);
                const hasNewer = yield* exists(tx, gt(from.seq, top), asc(from.seq));
                const hasOlder = yield* exists(tx, lt(from.seq, bottom), desc(from.seq));
                const items = rows.map((row) => ({ row, tags: tags(row.id) }));
                return { items, hasNewer, hasOlder, top, bottom };
              }),
            { isolationLevel: "repeatable read", accessMode: "read only" },
          )
          .pipe(Effect.orDie);
        return {
          items: yield* Effect.forEach(items, ({ row, tags }) => toSummary(row, tags)),
          before: hasNewer ? encodeCursor(top, filter) : null,
          after: hasOlder ? encodeCursor(bottom, filter) : null,
        };
      }),
      findNote: Effect.fn("findNote")(function* ({ userId, id }) {
        const found = yield* db
          .transaction(
            (tx) =>
              Effect.gen(function* () {
                const [row] = yield* tx.select(noteColumns).from(notes).where(liveNote(userId, id));
                return row && { row, tags: (yield* tagsOf(tx, userId, [row.id]))(row.id) };
              }),
            { isolationLevel: "repeatable read", accessMode: "read only" },
          )
          .pipe(Effect.orDie);
        if (!found) return yield* new NoteNotFound({ id });
        return yield* toNote(found.row, found.tags);
      }),
      createNote: Effect.fn("createNote")(function* ({ userId, id, title, body, tags }) {
        return yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const [inserted] = yield* tx
                .insert(notes)
                .values({ id, userId, title, body, snippet: noteSnippet(body) })
                .onConflictDoNothing({ target: [notes.userId, notes.id] })
                .returning(noteColumns);
              if (inserted) {
                if (tags.length)
                  yield* tx
                    .insert(noteTags)
                    .values(
                      tags.map((tag) => ({ userId, noteId: id, tag, noteSeq: inserted.seq })),
                    );
                return yield* toNote(inserted, tags);
              }
              // A replay of this creation finds its own live note with the same content; locked, so
              // its content and tags are read as one committed state.
              const [existing] = yield* tx
                .select(noteColumns)
                .from(notes)
                .where(liveNote(userId, id))
                .for("update");
              if (!existing || existing.title !== title || existing.body !== body)
                return yield* new NoteAlreadyExists({ id });
              const note = yield* withTags(tx, userId, existing);
              if (note.tags.join() !== tags.join()) return yield* new NoteAlreadyExists({ id });
              return note;
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }),
      updateNote: Effect.fn("updateNote")(function* ({ userId, id, title, body }) {
        return yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const current = yield* lockLive(tx, userId, id);
              if (current.title === title && current.body === body)
                return yield* withTags(tx, userId, current);
              const [row] = yield* tx
                .update(notes)
                .set({
                  title,
                  body,
                  snippet: noteSnippet(body),
                  updatedAt: sql`now()`,
                  version: sql`${notes.version} + 1`,
                })
                .where(liveNote(userId, id))
                .returning(noteColumns);
              return yield* withTags(tx, userId, yield* updated(row));
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }),
      saveNoteTag: Effect.fn("saveNoteTag")(function* ({ userId, id, tag, present }) {
        return yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const current = yield* lockLive(tx, userId, id);
              const changed = present
                ? yield* tx
                    .insert(noteTags)
                    .values({ userId, noteId: id, tag, noteSeq: current.seq })
                    .onConflictDoNothing()
                    .returning({ tag: noteTags.tag })
                : yield* tx
                    .delete(noteTags)
                    .where(
                      and(
                        eq(noteTags.userId, userId),
                        eq(noteTags.noteId, id),
                        eq(noteTags.tag, tag),
                      ),
                    )
                    .returning({ tag: noteTags.tag });
              if (!changed.length) return yield* withTags(tx, userId, current);
              const [row] = yield* tx
                .update(notes)
                .set({ updatedAt: sql`now()`, version: sql`${notes.version} + 1` })
                .where(liveNote(userId, id))
                .returning(noteColumns);
              return yield* withTags(tx, userId, yield* updated(row));
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }),
      softDeleteNote: Effect.fn("softDeleteNote")(function* ({ userId, id }) {
        return yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const [row] = yield* tx
                .select({ deletedAt: notes.deletedAt })
                .from(notes)
                .where(and(eq(notes.userId, userId), eq(notes.id, id)))
                .for("update");
              if (!row) return yield* new NoteNotFound({ id });
              if (row.deletedAt !== null) return;
              yield* tx
                .update(notes)
                .set({ deletedAt: sql`now()` })
                .where(and(eq(notes.userId, userId), eq(notes.id, id)));
              yield* tx
                .delete(noteTags)
                .where(and(eq(noteTags.userId, userId), eq(noteTags.noteId, id)));
            }),
          )
          .pipe(Effect.catchIf(isDatabaseError, Effect.die));
      }),
    });
  }),
);

// The note is locked, so its update always returns it.
const updated = (row: NoteRow | undefined) =>
  row ? Effect.succeed(row) : Effect.die("the locked note was not updated");

type NoteRow = Pick<
  typeof notes.$inferSelect,
  "id" | "title" | "body" | "snippet" | "seq" | "version" | "createdAt" | "updatedAt"
>;
type SummaryRow = Omit<NoteRow, "body" | "updatedAt">;

// Unknown stored tags sort first and then fail decoding.
const inCatalogOrder = (tags: ReadonlyArray<string>) =>
  tags.toSorted(
    (a, b) =>
      noteTagSchema.literals.indexOf(a as NoteTag) - noteTagSchema.literals.indexOf(b as NoteTag),
  );

// Stored rows are decoded with the owner's schema (excess columns such as `snippet` are dropped);
// bad stored data is a defect.
const toNote = (row: NoteRow, tags: ReadonlyArray<string>) =>
  Schema.decodeUnknownEffect(noteSchema)({
    ...row,
    tags,
    createdAt: DateTime.fromDateUnsafe(row.createdAt),
    updatedAt: DateTime.fromDateUnsafe(row.updatedAt),
  }).pipe(Effect.orDie);

const toSummary = (row: SummaryRow, tags: ReadonlyArray<string>) =>
  Schema.decodeUnknownEffect(noteSummarySchema)({
    ...row,
    tags,
    createdAt: DateTime.fromDateUnsafe(row.createdAt),
  }).pipe(Effect.orDie);

/** `<filter>:<boundary seq>`, base64url: opaque to clients, checked on decode. */
const encodeCursor = (seq: number, filter: NoteFilter): NoteCursor =>
  Schema.decodeSync(noteCursorSchema)(Buffer.from(`${filter}:${seq}`).toString("base64url"));

const decodeCursor = (cursor: NoteCursor, filter: NoteFilter) => {
  const decoded = Buffer.from(cursor, "base64url");
  // Buffer skips invalid characters; only the canonical encoding round-trips.
  const canonical = decoded.toString("base64url") === cursor;
  const match = canonical ? /^([a-z]+):(\d{1,15})$/.exec(decoded.toString()) : null;
  return match && match[1] === filter
    ? Effect.succeed(Number(match[2]))
    : Effect.fail(new InvalidCursor({ cursor }));
};
