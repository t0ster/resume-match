/** Todos' table, in the `public` Postgres schema; private to todos. */
import { isNull } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------- todos (reference feed demo) ----------

/** A user's todo. Deleted todos are kept so their positions stay valid as list cursors. */
export const todos = pgTable(
  "todos",
  {
    /** Browser-generated UUID, unique per user; repeated creation with it is idempotent. */
    id: uuid("id").notNull(),
    userId: text("user_id").notNull(), // external user id; no FK
    title: text("title").notNull(),
    completed: boolean("completed").notNull().default(false),
    /** Server-assigned, monotonic; lists order and page by it, newest (highest) first. */
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    /** Incremented by every change, so clients can tell the newer of two copies. */
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Soft deletion: deleted todos are never listed or changed. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    // Per user: another user's ID behaves exactly like an unused one.
    primaryKey({ columns: [t.userId, t.id] }),
    index("todos_live_user_seq_idx").on(t.userId, t.seq).where(isNull(t.deletedAt)),
    index("todos_live_user_completed_seq_idx")
      .on(t.userId, t.completed, t.seq)
      .where(isNull(t.deletedAt)),
  ],
);
