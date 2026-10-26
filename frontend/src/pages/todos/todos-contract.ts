import * as Schema from "effect/Schema"
import * as Rpc from "effect/rpc/Rpc"
import * as RpcGroup from "effect/rpc/RpcGroup"

/** Todo identifiers are chosen before creation and remain stable across retries. */
export const TodoId = Schema.NonEmptyString.pipe(Schema.brand("TodoId"))
export type TodoId = typeof TodoId.Type

/** Every mutation has a separate idempotency key, reused only for its retries. */
export const IdempotencyKey = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("IdempotencyKey")
)
export type IdempotencyKey = typeof IdempotencyKey.Type

/** Titles must already be trimmed and contain 1–200 characters. */
export const TodoTitle = Schema.String.check(
  Schema.isTrimmed(),
  Schema.isMinLength(1),
  Schema.isMaxLength(200)
)

/** The same todo schema validates RPC responses and hydrated atom values. */
export const Todo = Schema.Struct({
  id: TodoId,
  title: TodoTitle,
  completed: Schema.Boolean,
})
export interface Todo extends Schema.Schema.Type<typeof Todo> {}

/** Missing mutation targets remain distinguishable from transport failures. */
export class TodoNotFound extends Schema.TaggedError<TodoNotFound>()(
  "TodoNotFound",
  { id: TodoId }
) {
  override get message() {
    return "Todo no longer exists. Refresh the list."
  }
}

/** Soft-deleted IDs remain reserved and cannot be created again with a new key. */
export class TodoAlreadyExists extends Schema.TaggedError<TodoAlreadyExists>()(
  "TodoAlreadyExists",
  { id: TodoId }
) {
  override get message() {
    return "Todo ID is already reserved. Create a new todo instead."
  }
}

/** Reusing a key for another mutation or different input is rejected. */
export class IdempotencyConflict extends Schema.TaggedError<IdempotencyConflict>()(
  "IdempotencyConflict",
  { idempotencyKey: IdempotencyKey }
) {
  override get message() {
    return "Idempotency key was already used for a different operation or input."
  }
}

const mutationOptions = Schema.Struct({ idempotencyKey: IdempotencyKey })

/** Browser RPC and server rendering share this todo operation contract. */
export const TodosRpc = RpcGroup.make(
  Rpc.make("listTodos", { success: Schema.Array(Todo) }),
  Rpc.make("addTodo", {
    payload: {
      input: Schema.Struct({ id: TodoId, title: TodoTitle }),
      options: mutationOptions,
    },
    success: Todo,
    error: Schema.Union([TodoAlreadyExists, IdempotencyConflict]),
  }),
  Rpc.make("setTodoCompleted", {
    payload: {
      input: Schema.Struct({ id: TodoId, completed: Schema.Boolean }),
      options: mutationOptions,
    },
    success: Todo,
    error: Schema.Union([TodoNotFound, IdempotencyConflict]),
  }),
  Rpc.make("deleteTodo", {
    payload: {
      input: Schema.Struct({ id: TodoId }),
      options: mutationOptions,
    },
    success: Schema.Void,
    error: IdempotencyConflict,
  })
)
