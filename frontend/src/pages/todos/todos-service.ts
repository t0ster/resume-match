import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import { TodoId, TodoNotFound } from "./todos-contract"
import type { Todo, TodoRequestId, TodoTitle } from "./todos-contract"

interface Todos {
  readonly listTodos: () => Effect.Effect<ReadonlyArray<Todo>>
  readonly addTodo: (input: {
    readonly requestId: typeof TodoRequestId.Type
    readonly title: typeof TodoTitle.Type
  }) => Effect.Effect<Todo, TodoNotFound>
  readonly setTodoCompleted: (input: {
    readonly id: TodoId
    readonly completed: boolean
  }) => Effect.Effect<Todo, TodoNotFound>
  readonly deleteTodo: (input: { readonly id: TodoId }) => Effect.Effect<void>
}

interface TodoStore {
  readonly todos: ReadonlyArray<Todo>
  readonly creations: ReadonlyMap<typeof TodoRequestId.Type, TodoId>
}

/** Owns the shared todo store; acquiring a new layer starts a separate list. */
export class TodosService extends Context.Service<TodosService, Todos>()(
  "todos/TodosService"
) {}

/** Process-local demo storage, including creation receipts for safe retries. */
export const todosServiceLayer = Layer.effect(
  TodosService,
  Effect.gen(function* () {
    const store = yield* Ref.make<TodoStore>({
      todos: [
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
      ],
      creations: new Map<typeof TodoRequestId.Type, TodoId>(),
    })

    return TodosService.of({
      listTodos: Effect.fn("Todos.listTodos")(function* () {
        return (yield* Ref.get(store)).todos
      }),
      addTodo: Effect.fn("Todos.addTodo")(function* (input) {
        const id = yield* Effect.sync(() => TodoId.make(crypto.randomUUID()))
        const result = yield* Ref.modify(
          store,
          (state): [Todo | TodoNotFound, TodoStore] => {
            const existing = state.creations.get(input.requestId)
            if (existing) {
              return [
                state.todos.find((todo) => todo.id === existing) ??
                  new TodoNotFound({ id: existing }),
                state,
              ]
            }
            const todo = {
              id,
              title: input.title,
              completed: false,
            }
            return [
              todo,
              {
                todos: [...state.todos, todo],
                creations: new Map(state.creations).set(
                  input.requestId,
                  todo.id
                ),
              },
            ]
          }
        )
        return result instanceof TodoNotFound
          ? yield* Effect.fail(result)
          : result
      }),
      setTodoCompleted: Effect.fn("Todos.setTodoCompleted")(function* (input) {
        const result = yield* Ref.modify(store, (state) => {
          const current = state.todos.find((todo) => todo.id === input.id)
          if (!current) return [undefined, state]
          const updated = { ...current, completed: input.completed }
          return [
            updated,
            {
              ...state,
              todos: state.todos.map((todo) =>
                todo.id === input.id ? updated : todo
              ),
            },
          ]
        })
        return (
          result ?? (yield* Effect.fail(new TodoNotFound({ id: input.id })))
        )
      }),
      deleteTodo: Effect.fn("Todos.deleteTodo")(function* ({ id }) {
        yield* Ref.update(store, (state) => ({
          ...state,
          todos: state.todos.filter((todo) => todo.id !== id),
        }))
      }),
    })
  })
)
