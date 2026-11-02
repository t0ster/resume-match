export * as TodosStore from "./store";

import { and, asc, desc, eq, gt, isNull, lt, type SQL, sql } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";

import { todos } from "#packages/db/schema";
import { Database } from "#packages/db/service";

import {
  type CreateTodoInput,
  InvalidCursor,
  type ListTodosInput,
  type ListTodosOutput,
  type SetTodoCompletedInput,
  type Todo,
  TodoAlreadyExists,
  type TodoCursor,
  type TodoFilter,
  todoCursorSchema,
  todoIdSchema,
  TodoNotFound,
  type TodoRef,
} from "../schema";

/**
 * Todo persistence. Every query is scoped to the caller's user, and to live (not deleted) rows
 * except deletion and creation's ID check. Database failures are defects.
 */
export interface Interface {
  /** Keyset page over live todos by descending sequence; never OFFSET. */
  readonly listTodos: (input: ListTodosInput) => Effect.Effect<ListTodosOutput, InvalidCursor>;
  /**
   * Inserts a todo; IDs are unique per user. An existing live todo of the user with the same ID and
   * title is returned instead.
   */
  readonly createTodo: (input: CreateTodoInput) => Effect.Effect<Todo, TodoAlreadyExists>;
  /** Sets completion on a live todo of the user. */
  readonly saveTodoCompleted: (input: SetTodoCompletedInput) => Effect.Effect<Todo, TodoNotFound>;
  /** Soft-deletes a todo of the user; deleting a deleted todo succeeds and keeps its time. */
  readonly softDeleteTodo: (input: TodoRef) => Effect.Effect<void, TodoNotFound>;
}

/** SQL representations and cursor encoding stay private. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/todos/TodosStore",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;

    const todoColumns = {
      id: todos.id,
      title: todos.title,
      completed: todos.completed,
      seq: todos.seq,
      version: todos.version,
    };

    /** The user's live todos in the filter; matches the partial indexes. */
    const live = (userId: string, filter: TodoFilter, ...more: SQL[]) =>
      and(
        eq(todos.userId, userId),
        isNull(todos.deletedAt),
        filter === "all" ? undefined : eq(todos.completed, filter === "completed"),
        ...more,
      );

    type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

    // Ordered by sequence so the planner walks the partial index instead of scanning the table.
    const exists = (tx: Transaction, where: SQL | undefined, order: SQL) =>
      tx
        .select({ one: sql<number>`1` })
        .from(todos)
        .where(where)
        .orderBy(order)
        .limit(1)
        .pipe(Effect.map((rows) => rows.length > 0));

    return Service.of({
      listTodos: Effect.fn("listTodos")(function* ({ userId, filter, cursor, direction, limit }) {
        // Exclusive boundary sequence: `next` reads below it, `previous` above it.
        const boundary =
          cursor === undefined
            ? direction === "next"
              ? Number.MAX_SAFE_INTEGER
              : 0
            : yield* decodeCursor(cursor, filter);
        // Repeatable read: the page and its boundaries come from one snapshot, so a creation
        // committing meanwhile cannot leave `before`/`after` inconsistent with the items.
        const { rows, hasNewer, hasOlder, top, bottom } = yield* db
          .transaction(
            (tx) =>
              Effect.gen(function* () {
                const rows = yield* tx
                  .select(todoColumns)
                  .from(todos)
                  .where(
                    live(
                      userId,
                      filter,
                      direction === "next" ? lt(todos.seq, boundary) : gt(todos.seq, boundary),
                    ),
                  )
                  .orderBy(direction === "next" ? desc(todos.seq) : asc(todos.seq))
                  .limit(limit);
                if (direction === "previous") rows.reverse();
                // An empty page has no rows of its own: its edges are the boundary itself.
                const top = rows[0]?.seq ?? (direction === "next" ? boundary - 1 : boundary);
                const bottom = rows.at(-1)?.seq ?? (direction === "next" ? boundary : boundary + 1);
                const hasNewer = yield* exists(
                  tx,
                  live(userId, filter, gt(todos.seq, top)),
                  asc(todos.seq),
                );
                const hasOlder = yield* exists(
                  tx,
                  live(userId, filter, lt(todos.seq, bottom)),
                  desc(todos.seq),
                );
                return { rows, hasNewer, hasOlder, top, bottom };
              }),
            { isolationLevel: "repeatable read", accessMode: "read only" },
          )
          .pipe(Effect.orDie);
        return {
          items: yield* Effect.forEach(rows, toTodo),
          before: hasNewer ? encodeCursor(top, filter) : null,
          after: hasOlder ? encodeCursor(bottom, filter) : null,
        };
      }),
      createTodo: Effect.fn("createTodo")(function* ({ userId, id, title }) {
        const [inserted] = yield* db
          .insert(todos)
          .values({ id, userId, title })
          .onConflictDoNothing({ target: [todos.userId, todos.id] })
          .returning(todoColumns)
          .pipe(Effect.orDie);
        if (inserted) return yield* toTodo(inserted);
        // A replay of this creation finds its own live row with the same title.
        const [existing] = yield* db
          .select(todoColumns)
          .from(todos)
          .where(live(userId, "all", eq(todos.id, id), eq(todos.title, title)))
          .pipe(Effect.orDie);
        if (!existing) return yield* new TodoAlreadyExists({ id });
        return yield* toTodo(existing);
      }),
      saveTodoCompleted: Effect.fn("saveTodoCompleted")(function* ({ userId, id, completed }) {
        const [row] = yield* db
          .update(todos)
          .set({ completed, updatedAt: sql`now()`, version: sql`${todos.version} + 1` })
          .where(live(userId, "all", eq(todos.id, id)))
          .returning(todoColumns)
          .pipe(Effect.orDie);
        if (!row) return yield* new TodoNotFound({ id });
        return yield* toTodo(row);
      }),
      softDeleteTodo: Effect.fn("softDeleteTodo")(function* ({ userId, id }) {
        const deleted = yield* db
          .update(todos)
          .set({ deletedAt: sql`coalesce(${todos.deletedAt}, now())` })
          .where(and(eq(todos.userId, userId), eq(todos.id, id)))
          .returning({ id: todos.id })
          .pipe(Effect.orDie);
        if (!deleted.length) return yield* new TodoNotFound({ id });
      }),
    });
  }),
);

// Stored IDs are decoded with the owner's schema; bad stored data is a defect.
const toTodo = (row: Pick<typeof todos.$inferSelect, keyof Todo>) =>
  Schema.decodeUnknownEffect(todoIdSchema)(row.id).pipe(
    Effect.map((id): Todo => ({ ...row, id })),
    Effect.orDie,
  );

/** `<filter>:<boundary sequence>`, base64url: opaque to clients, checked on decode. */
const encodeCursor = (seq: number, filter: TodoFilter): TodoCursor =>
  Schema.decodeSync(todoCursorSchema)(Buffer.from(`${filter}:${seq}`).toString("base64url"));

const decodeCursor = (cursor: TodoCursor, filter: TodoFilter) => {
  const decoded = Buffer.from(cursor, "base64url");
  // Buffer skips invalid characters; only the canonical encoding round-trips.
  const canonical = decoded.toString("base64url") === cursor;
  const match = canonical ? /^(all|active|completed):(\d{1,15})$/.exec(decoded.toString()) : null;
  return match && match[1] === filter
    ? Effect.succeed(Number(match[2]))
    : Effect.fail(new InvalidCursor({ cursor }));
};
