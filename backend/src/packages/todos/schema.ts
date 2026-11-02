/**
 * Side-effect-free todo contracts, shared by the service and HTTP clients. Todo IDs are generated
 * by the browser, so creation is repeat-safe without an idempotency ledger.
 * @packageDocumentation
 */
import { Schema, Struct } from "effect";

import { userIdSchema } from "#lib/auth";

/** Browser-generated todo ID; a UUID. */
export const todoIdSchema = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("TodoId"));

/** Browser-generated todo ID. */
export type TodoId = typeof todoIdSchema.Type;

/** One live todo. */
export const todoSchema = Schema.Struct({
  id: todoIdSchema,
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  completed: Schema.Boolean,
  /** Server-assigned position; lists are ordered by it, newest (highest) first. */
  seq: Schema.Int.check(Schema.isGreaterThan(0)),
  /** Row version, incremented by every change; the higher of two copies is newer. */
  version: Schema.Int.check(Schema.isGreaterThan(0)),
});

/** One live todo. */
export type Todo = typeof todoSchema.Type;

/** Which todos a list reads: all, only active (not completed) or only completed. */
export const todoFilterSchema = Schema.Literals(["all", "active", "completed"]);

/** Which todos a list reads. */
export type TodoFilter = typeof todoFilterSchema.Type;

/**
 * Opaque list position from a list output's `before` or `after`, tied to the filter it was read
 * with; still valid after its boundary todo is deleted.
 */
export const todoCursorSchema = Schema.NonEmptyString.pipe(Schema.brand("TodoCursor"));

/** Opaque list position. */
export type TodoCursor = typeof todoCursorSchema.Type;

/**
 * One page of the user's todos, newest first. `next` reads older todos after `cursor`, `previous`
 * newer todos before it. Without a cursor, `next` starts at the newest todo and `previous` at
 * the oldest.
 */
export const listTodosInputSchema = Schema.Struct({
  userId: userIdSchema,
  filter: todoFilterSchema,
  cursor: Schema.optional(todoCursorSchema),
  direction: Schema.Literals(["next", "previous"]),
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
});

/** Input of listTodos. */
export type ListTodosInput = typeof listTodosInputSchema.Type;

/**
 * A page, newest first. `before` reads the newer todos above it, `after` the older todos below
 * it; each is null when no todo exists in that direction.
 */
export const listTodosOutputSchema = Schema.Struct({
  items: Schema.Array(todoSchema),
  before: Schema.NullOr(todoCursorSchema),
  after: Schema.NullOr(todoCursorSchema),
});

/** Output of listTodos. */
export type ListTodosOutput = typeof listTodosOutputSchema.Type;

/** A new active todo with a browser-generated ID; repeating it with the same title is safe. */
export const createTodoInputSchema = Schema.Struct({
  userId: userIdSchema,
  ...Struct.pick(todoSchema.fields, ["id", "title"]),
});

/** Input of createTodo. */
export type CreateTodoInput = typeof createTodoInputSchema.Type;

/** Sets one todo's completion; a setter, so repeats are safe. */
export const setTodoCompletedInputSchema = Schema.Struct({
  userId: userIdSchema,
  ...Struct.pick(todoSchema.fields, ["id", "completed"]),
});

/** Input of setTodoCompleted. */
export type SetTodoCompletedInput = typeof setTodoCompletedInputSchema.Type;

/** One of the user's todos. */
export const todoRefSchema = Schema.Struct({
  userId: userIdSchema,
  id: todoIdSchema,
});

/** Input of deleteTodo. */
export type TodoRef = typeof todoRefSchema.Type;

/** The todo is absent, deleted or not the user's; these cases are indistinguishable. */
export class TodoNotFound extends Schema.TaggedError<TodoNotFound>()(
  "TodoNotFound",
  { id: todoIdSchema },
  { httpApiStatus: 404 },
) {}

/** The user already used the todo ID, for a deleted todo or another title. */
export class TodoAlreadyExists extends Schema.TaggedError<TodoAlreadyExists>()(
  "TodoAlreadyExists",
  { id: todoIdSchema },
  { httpApiStatus: 409 },
) {}

/** The cursor is malformed or was read with another filter. */
export class InvalidCursor extends Schema.TaggedError<InvalidCursor>()(
  "InvalidCursor",
  { cursor: Schema.String },
  { httpApiStatus: 400 },
) {}
