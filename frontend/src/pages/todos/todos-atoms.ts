import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import * as RpcClientError from "effect/rpc/RpcClientError"
import * as Schema from "effect/Schema"
import { TodosClient, makeTodosClientLayer } from "./todos-client"
import { Todo, TodoId, TodoNotFound } from "./todos-contract"
import type { TodoRequestId, TodoTitle } from "./todos-contract"

/** Each optimistic operation owns its rollback and creation retry identity. */
export type TodoChange =
  | {
      readonly _tag: "Add"
      readonly requestId: typeof TodoRequestId.Type
      readonly title: typeof TodoTitle.Type
      readonly retrying: boolean
    }
  | {
      readonly _tag: "SetCompleted"
      readonly requestId: typeof TodoRequestId.Type
      readonly id: TodoId
      readonly completed: boolean
    }
  | {
      readonly _tag: "Delete"
      readonly requestId: typeof TodoRequestId.Type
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

/** Provisional IDs only exist until the server confirms an add operation. */
export function todoChangeId(change: TodoChange): TodoId {
  return change._tag === "Add" ? TodoId.make(change.requestId) : change.id
}

/** A retried add may alias an existing server row whose ID is not known yet. */
export function todoChangesConflict(left: TodoChange, right: TodoChange) {
  return (
    todoChangeId(left) === todoChangeId(right) ||
    (left._tag === "Add" && left.retrying && right._tag !== "Add") ||
    (right._tag === "Add" && right.retrying && left._tag !== "Add")
  )
}

/** Overlay pending changes on confirmed data instead of snapshot-based rollback. */
export const visibleTodosAtom = Atom.make((get) => {
  const pending = get(pendingTodosAtom)
  return AsyncResult.map(get(confirmedTodosAtom), (todos) =>
    pending.reduce<ReadonlyArray<Todo>>((current, change) => {
      switch (change._tag) {
        case "Add":
          return [
            ...current,
            { id: todoChangeId(change), title: change.title, completed: false },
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
        pending.some((item) => todoChangesConflict(item, change))
      ) {
        return
      }

      Atom.batch(() => {
        registry.set(pendingTodosAtom, [...pending, change])
        registry.set(
          todoFailuresAtom,
          registry
            .get(todoFailuresAtom)
            .filter(
              (failure) => todoChangeId(failure.change) !== todoChangeId(change)
            )
        )
      })

      const client = yield* TodosClient
      const result = yield* Effect.exit(
        Effect.gen(function* () {
          switch (change._tag) {
            case "Add":
              return yield* client.addTodo(change)
            case "SetCompleted":
              return yield* client.setTodoCompleted(change)
            case "Delete":
              yield* client.deleteTodo(change)
              return undefined
          }
        }).pipe(Effect.timeout("10 seconds"))
      )

      Atom.batch(() => {
        if (Exit.isSuccess(result)) {
          registry.set(
            confirmedTodosAtom,
            AsyncResult.map(registry.get(confirmedTodosAtom), (todos) => {
              if (change._tag === "Delete") {
                return todos.filter((todo) => todo.id !== change.id)
              }
              const saved = result.value
              if (!saved) return todos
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
                error instanceof TodoNotFound
                  ? error.message
                  : "Todo could not be saved. Retry or refresh to check the server.",
            },
          ])
        }
        registry.set(
          pendingTodosAtom,
          registry
            .get(pendingTodosAtom)
            .filter((item) => item.requestId !== change.requestId)
        )
      })
    }),
    { concurrent: true }
  )
  .pipe(Atom.keepAlive)
