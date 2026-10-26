import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import {
  IdempotencyConflict,
  TodoAlreadyExists,
  TodoId,
  TodoNotFound,
} from "./todos-contract"
import type { IdempotencyKey, Todo, TodoTitle } from "./todos-contract"

interface MutationOptions {
  readonly idempotencyKey: IdempotencyKey
}

interface TodoStoreOperations {
  readonly list: () => Effect.Effect<ReadonlyArray<Todo>>
  readonly create: (
    input: { readonly id: TodoId; readonly title: typeof TodoTitle.Type },
    options: MutationOptions
  ) => Effect.Effect<Todo, TodoAlreadyExists | IdempotencyConflict>
  readonly setCompleted: (
    input: { readonly id: TodoId; readonly completed: boolean },
    options: MutationOptions
  ) => Effect.Effect<Todo, TodoNotFound | IdempotencyConflict>
  readonly delete: (
    input: { readonly id: TodoId },
    options: MutationOptions
  ) => Effect.Effect<void, IdempotencyConflict>
}

interface StoredTodo {
  readonly todo: Todo
  readonly deleted: boolean
}

type MutationError = TodoAlreadyExists | TodoNotFound

interface MutationReceipt {
  readonly fingerprint: string
  readonly result: Result.Result<unknown, MutationError>
}

interface StoreState {
  readonly todos: ReadonlyMap<TodoId, StoredTodo>
  readonly receipts: ReadonlyMap<IdempotencyKey, MutationReceipt>
}

/**
 * Owns soft deletes and atomic idempotency for every mutation.
 * A repeated key replays its original result, including domain failures.
 */
export class TodoStore extends Context.Service<
  TodoStore,
  TodoStoreOperations
>()("todos/TodoStore") {}

/** Demo rows, soft deletes, and mutation receipts live until this layer is disposed. */
export const todoStoreLayer = Layer.effect(
  TodoStore,
  Effect.gen(function* () {
    const seeds: ReadonlyArray<Todo> = [
      {
        id: TodoId.make("todo-1"),
        title: "Try optimistic updates",
        completed: false,
      },
      {
        id: TodoId.make("todo-2"),
        title: "Inspect the Effect RPC request",
        completed: true,
      },
    ]
    const store = yield* Ref.make<StoreState>({
      todos: new Map(seeds.map((todo) => [todo.id, { todo, deleted: false }])),
      receipts: new Map(),
    })

    // The row transition and its receipt commit in the same synchronous Ref update.
    const mutate = <TValue, TError extends MutationError>(
      fingerprint: string,
      { idempotencyKey }: MutationOptions,
      transition: (
        todos: StoreState["todos"]
      ) => readonly [Result.Result<TValue, TError>, StoreState["todos"]]
    ): Effect.Effect<TValue, TError | IdempotencyConflict> =>
      Ref.modify(
        store,
        (
          state
        ): [
          Result.Result<TValue, TError | IdempotencyConflict>,
          StoreState,
        ] => {
          const receipt = state.receipts.get(idempotencyKey)
          if (receipt) {
            if (receipt.fingerprint !== fingerprint) {
              return [
                Result.fail(new IdempotencyConflict({ idempotencyKey })),
                state,
              ]
            }
            // SAFETY: the fingerprint includes the operation and all inputs; only that operation writes this result type.
            return [receipt.result as Result.Result<TValue, TError>, state]
          }
          const [result, todos] = transition(state.todos)
          return [
            result,
            {
              todos,
              receipts: new Map(state.receipts).set(idempotencyKey, {
                fingerprint,
                result,
              }),
            },
          ]
        }
      ).pipe(Effect.flatMap(Effect.fromResult))

    return TodoStore.of({
      list: Effect.fn("TodoStore.list")(function* () {
        return Array.from((yield* Ref.get(store)).todos.values())
          .filter((entry) => !entry.deleted)
          .map((entry) => entry.todo)
      }),
      create: Effect.fn("TodoStore.create")(function* ({ id, title }, options) {
        return yield* mutate(
          JSON.stringify(["create", id, title]),
          options,
          (todos) => {
            if (todos.has(id)) {
              return [Result.fail(new TodoAlreadyExists({ id })), todos]
            }
            const todo = { id, title, completed: false }
            return [
              Result.succeed(todo),
              new Map(todos).set(id, { todo, deleted: false }),
            ]
          }
        )
      }),
      setCompleted: Effect.fn("TodoStore.setCompleted")(function* (
        { id, completed },
        options
      ) {
        return yield* mutate(
          JSON.stringify(["setCompleted", id, completed]),
          options,
          (todos) => {
            const current = todos.get(id)
            if (!current || current.deleted) {
              return [Result.fail(new TodoNotFound({ id })), todos]
            }
            const todo = { ...current.todo, completed }
            return [
              Result.succeed(todo),
              new Map(todos).set(id, { todo, deleted: false }),
            ]
          }
        )
      }),
      delete: Effect.fn("TodoStore.delete")(function* ({ id }, options) {
        return yield* mutate(
          JSON.stringify(["delete", id]),
          options,
          (todos) => {
            const current = todos.get(id)
            return [
              Result.succeed(undefined),
              current && !current.deleted
                ? new Map(todos).set(id, { ...current, deleted: true })
                : todos,
            ]
          }
        )
      }),
    })
  })
)
