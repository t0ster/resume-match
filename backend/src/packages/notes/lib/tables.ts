/** Notes' tables, in the `public` Postgres schema; private to notes. */
import { isNull } from "drizzle-orm";
import {
  bigint,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/** A user's note. Deleted notes are kept so their positions stay valid as list cursors. */
export const notes = pgTable(
  "notes",
  {
    /** Browser-generated UUID, unique per user; repeated creation with it is idempotent. */
    id: uuid("id").notNull(),
    userId: text("user_id").notNull(), // external user id; no FK
    title: text("title").notNull(),
    /** Markdown. */
    body: text("body").notNull(),
    /** `noteSnippet(body)`, written with the body so lists never read bodies. */
    snippet: text("snippet").notNull(),
    /** Server-assigned, monotonic creation order; lists page by it, highest first. */
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    /** Incremented by every change, so clients can tell the newer of two copies. */
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Soft deletion: deleted notes are never listed, read or changed. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    // Per user: another user's ID behaves exactly like an unused one.
    primaryKey({ columns: [t.userId, t.id] }),
    index("notes_live_user_seq_idx").on(t.userId, t.seq).where(isNull(t.deletedAt)),
  ],
);

/**
 * One row per (live note, tag); removed with the note's soft deletion. Copies the note's immutable
 * seq so a tag-filtered keyset page is one ordered index range.
 */
export const noteTags = pgTable(
  "note_tags",
  {
    userId: text("user_id").notNull(),
    noteId: uuid("note_id").notNull(),
    /** Catalog value. */
    tag: text("tag").notNull(),
    /** = notes.seq, which never changes. */
    noteSeq: bigint("note_seq", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.noteId, t.tag] }),
    index("note_tags_user_tag_seq_idx").on(t.userId, t.tag, t.noteSeq),
    foreignKey({
      name: "note_tags_note_fk",
      columns: [t.userId, t.noteId],
      foreignColumns: [notes.userId, notes.id],
    }).onDelete("cascade"),
  ],
);
