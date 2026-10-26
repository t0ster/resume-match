import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import * as RpcClientError from "effect/rpc/RpcClientError"
import * as Schema from "effect/Schema"
import { TodosClient, makeTodosClientLayer } from "./todos-client"
import {
  IdempotencyConflict,
  Todo,
  TodoAlreadyExists,
  TodoNotFound,
} from "./todos-contract"
import type { IdempotencyKey, TodoId, TodoTitle } from "./todos-contract"

/** Each optimistic operation retains its own idempotency key for every retry. */
export type TodoChange =
  | {
      readonly _tag: "Add"
      readonly idempotencyKey: IdempotencyKey
      readonly id: TodoId
      readonly title: typeof TodoTitle.Type
    }
  | {
      readonly _tag: "SetCompleted"
      readonly idempotencyKey: IdempotencyKey
      readonly id: TodoId
      readonly completed: boolean
    }
  | {
      readonly _tag: "Delete"
      readonly idempotencyKey: IdempotencyKey
      readonly id: TodoId
    }

const runtime = Atom.runtime(makeTodosClientLayer())
const remoteTodos = runtime
  .atom(Effect.flatMap(TodosClient, (client) => client.listTodos()))
  .pipe(
    Atom.keepAlive,
    Atom.serializable({
      key: "todos/confirmed",
      skipInitialRun: true,
      schema: AsyncResult.Schema({
        success: Schema.Array(Todo),
        error: RpcClientError.RpcClientError,
      }),
    })
  )
type TodosResult = Atom.Type<typeof remoteTodos>

/** Confirmed server state is hydrated once, then reconciled per mutation. */
export const confirmedTodosAtom = Atom.writable(
  (get) => get(remoteTodos),
  (ctx, result: TodosResult) => ctx.setSelf(result),
  (refresh) => refresh(remoteTodos)
).pipe(Atom.keepAlive)

/** Pending changes are registry-local and never serialized into SSR responses. */
export const pendingTodosAtom = Atom.make<ReadonlyArray<TodoChange>>([]).pipe(
  Atom.keepAlive
)

/** Failed operations retain their input for an explicit retry or dismissal. */
export const todoFailuresAtom = Atom.make<
  ReadonlyArray<{ readonly change: TodoChange; readonly message: string }>
>([]).pipe(Atom.keepAlive)

/** Overlay pending changes on confirmed data instead of snapshot-based rollback. */
export const visibleTodosAtom = Atom.make((get) => {
  const pending = get(pendingTodosAtom)
  return AsyncResult.map(get(confirmedTodosAtom), (todos) =>
    pending.reduce<ReadonlyArray<Todo>>((current, change) => {
      switch (change._tag) {
        case "Add":
          return current.some((todo) => todo.id === change.id)
            ? current
            : [
                ...current,
                { id: change.id, title: change.title, completed: false },
              ]
        case "SetCompleted":
          return current.map((todo) =>
            todo.id === change.id
              ? { ...todo, completed: change.completed }
              : todo
          )
        case "Delete":
          return current.filter((todo) => todo.id !== change.id)
      }
    }, todos)
  )
})

/** Different rows can save concurrently; a pending row cannot be edited twice. */
export const changeTodoAtom = runtime
  .fn<TodoChange>()(
    Effect.fn("Todos.changeOptimistically")(function* (change, get) {
      // Concurrent writes outlive this atom evaluation's disposable get context.
      const registry = get.registry
      const current = registry.get(confirmedTodosAtom)
      const pending = registry.get(pendingTodosAtom)
      if (
        !AsyncResult.isSuccess(current) ||
        current.waiting ||
        pending.some((item) => item.id === change.id)
      ) {
        return
      }

      Atom.batch(() => {
        registry.set(pendingTodosAtom, [...pending, change])
        registry.set(
          todoFailuresAtom,
          registry
            .get(todoFailuresAtom)
            .filter((failure) => failure.change.id !== change.id)
        )
      })

      const client = yield* TodosClient
      const result = yield* Effect.exit(
        Effect.gen(function* () {
          const options = { idempotencyKey: change.idempotencyKey }
          switch (change._tag) {
            case "Add":
              yield* client.addTodo({
                input: { id: change.id, title: change.title },
                options,
              })
              break
            case "SetCompleted":
              yield* client.setTodoCompleted({
                input: { id: change.id, completed: change.completed },
                options,
              })
              break
            case "Delete":
              yield* client.deleteTodo({ input: { id: change.id }, options })
              break
          }
          // Replayed responses describe the first execution, not the current row.
          const todos = yield* client.listTodos()
          return todos.find((todo) => todo.id === change.id)
        }).pipe(Effect.timeout("10 seconds"))
      )

      Atom.batch(() => {
        if (Exit.isSuccess(result)) {
          registry.set(
            confirmedTodosAtom,
            AsyncResult.map(registry.get(confirmedTodosAtom), (todos) => {
              const saved = result.value
              if (!saved) {
                return todos.filter((todo) => todo.id !== change.id)
              }
              return todos.some((todo) => todo.id === saved.id)
                ? todos.map((todo) => (todo.id === saved.id ? saved : todo))
                : [...todos, saved]
            })
          )
        } else {
          const error = Cause.squash(result.cause)
          registry.set(todoFailuresAtom, [
            ...registry.get(todoFailuresAtom),
            {
              change,
              message:
                error instanceof TodoNotFound ||
                error instanceof TodoAlreadyExists ||
                error instanceof IdempotencyConflict
                  ? error.message
                  : "Todo state could not be confirmed. Retry or refresh to check the server.",
            },
          ])
        }
        registry.set(
          pendingTodosAtom,
          registry
            .get(pendingTodosAtom)
            .filter((item) => item.idempotencyKey !== change.idempotencyKey)
        )
      })
    }),
    { concurrent: true }
  )
  .pipe(Atom.keepAlive)
