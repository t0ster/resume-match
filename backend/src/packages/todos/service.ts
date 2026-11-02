export * as Todos from "./service";

import { Context, Effect, Layer } from "effect";

import { TodosStore } from "./lib/store";
import type * as TodosSchema from "./schema";

export interface Interface {
  /**
   * One page of the user's live todos in the filter, newest first; empty for unknown users.
   * Fails on malformed cursors and cursors read with another filter.
   */
  readonly listTodos: (
    input: TodosSchema.ListTodosInput,
  ) => Effect.Effect<TodosSchema.ListTodosOutput, TodosSchema.InvalidCursor>;
  /**
   * Creates an active todo. Repeating a creation with the same ID and title returns the existing
   * todo; any other use of a taken ID fails.
   */
  readonly createTodo: (
    input: TodosSchema.CreateTodoInput,
  ) => Effect.Effect<TodosSchema.Todo, TodosSchema.TodoAlreadyExists>;
  /** Sets one live todo's completion; repeats are safe. */
  readonly setTodoCompleted: (
    input: TodosSchema.SetTodoCompletedInput,
  ) => Effect.Effect<TodosSchema.Todo, TodosSchema.TodoNotFound>;
  /** Deletes one of the user's todos; deleting it again succeeds. */
  readonly deleteTodo: (
    input: TodosSchema.TodoRef,
  ) => Effect.Effect<void, TodosSchema.TodoNotFound>;
}

/**
 * Todos: a user's todo list, read as keyset pages newest first, with repeat-safe mutations on
 * browser-generated IDs. The reference feed for the frontend's paging and optimistic updates.
 * Infrastructure failures are defects; callers see only the domain errors in `./schema`.
 */
export class Service extends Context.Service<Service, Interface>()("resume-match/todos/Todos") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* TodosStore.Service;

    return Service.of({
      listTodos: Effect.fn("Todos.listTodos")((input) => store.listTodos(input)),
      createTodo: Effect.fn("Todos.createTodo")((input) => store.createTodo(input)),
      setTodoCompleted: Effect.fn("Todos.setTodoCompleted")((input) =>
        store.saveTodoCompleted(input),
      ),
      deleteTodo: Effect.fn("Todos.deleteTodo")((input) => store.softDeleteTodo(input)),
    });
  }),
).pipe(Layer.provide(TodosStore.layer));
