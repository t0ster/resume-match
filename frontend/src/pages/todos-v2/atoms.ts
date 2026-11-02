import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import type { AtomRegistry } from "effect/reactivity/AtomRegistry"
import {
  listTodosOutputSchema,
  todoFilterSchema,
} from "@repo/backend/todos/schema"
import type {
  ListTodosInput,
  Todo,
  TodoFilter,
  TodoId,
} from "@repo/backend/todos/schema"
import {
  createTodo,
  deleteTodo,
  listTodos,
  setTodoCompleted,
} from "#pages/todos-v2/api/todos.functions.ts"
import {
  addTodoPage,
  applyTodoFirstPage,
  confirmTodoChanged,
  confirmTodoCreated,
  todoEdgeCursor,
  emptyTodoFeed,
  TODO_PAGE_SIZE,
  visibleTodoIds,
} from "#pages/todos-v2/lib/todo-feed.ts"
import type {
  TodoFeedState,
  TodoLoadDirection,
} from "#pages/todos-v2/lib/todo-feed.ts"

/** A list read failed; serializable so an SSR failure hydrates as one. */
export class TodosReadFailed extends Schema.TaggedError<TodosReadFailed>()(
  "TodosReadFailed",
  { message: Schema.String }
) {}

/** One row's change, kept whole so a retry repeats the same input. */
export type TodoRowChange =
  | { readonly _tag: "Create"; readonly title: string }
  | { readonly _tag: "SetCompleted"; readonly completed: boolean }
  | { readonly _tag: "Delete" }

/** A row's change failed; carries the change for retry. */
export class TodoChangeFailed extends Data.TaggedError("TodoChangeFailed")<{
  readonly message: string
  readonly change: TodoRowChange
}> {}

/** Reads one page; interrupting the read aborts the server-function request. */
const readPage = (data: Omit<ListTodosInput, "userId">) =>
  Effect.tryPromise({
    try: (signal) => listTodos({ data, signal }),
    catch: () => new TodosReadFailed({ message: "Todos could not be loaded." }),
  })

/** The filter the window reads; changing it resets the window. */
const filterAtom = Atom.make<TodoFilter>("all")

/**
 * The newest page of the current filter. SSR reads it in the route loader and hydrates it, so
 * the browser skips the initial read. A filter change re-reads it, interrupting an obsolete read.
 */
export const todoFirstPageAtom = Atom.make((get) => {
  // Read outside the effect: a hydrated value skips the run, but must still track the filter.
  const filter = get(filterAtom)
  return readPage({ filter, direction: "next", limit: TODO_PAGE_SIZE }).pipe(
    Effect.map((page) => ({ filter, page }))
  )
}).pipe(
  Atom.keepAlive,
  Atom.serializable({
    key: "todos-v2/first-page",
    skipInitialRun: true,
    schema: AsyncResult.Schema({
      success: Schema.Struct({
        filter: todoFilterSchema,
        page: listTodosOutputSchema,
      }),
      error: TodosReadFailed,
    }),
  })
)

/**
 * The feed: the row cache, the bounded window, pending creations and failed changes. Each (re)read
 * first page starts a fresh window over the kept cache; loads and mutation results merge into it
 * (`TodoFeedState`). Kept alive like its seed. Refreshing it re-reads the first page.
 */
export const todoFeedAtom: Atom.Writable<
  TodoFeedState<TodosReadFailed>,
  (state: TodoFeedState<TodosReadFailed>) => TodoFeedState<TodosReadFailed>
> = Atom.writable(
  (get) =>
    applyTodoFirstPage(
      Option.getOrElse(
        get.self<TodoFeedState<TodosReadFailed>>(),
        (): TodoFeedState<TodosReadFailed> => emptyTodoFeed
      ),
      get(todoFirstPageAtom)
    ),
  (
    ctx,
    update: (
      state: TodoFeedState<TodosReadFailed>
    ) => TodoFeedState<TodosReadFailed>
  ) => ctx.setSelf(update(ctx.get(todoFeedAtom))),
  (refresh) => refresh(todoFirstPageAtom)
).pipe(Atom.keepAlive)

/** The window alone, for status and paging. */
export const todoWindowAtom = Atom.make((get) => get(todoFeedAtom).window)

/** Loads the page beyond one edge of the window; a reset during the read discards it. */
export const loadTodoPageAtom = Atom.fn(
  Effect.fnUntraced(function* (
    direction: TodoLoadDirection,
    get: Atom.FnContext
  ) {
    const current = get(todoFeedAtom).window
    if (!AsyncResult.isSuccess(current)) return
    const { filter } = current.value
    const cursor = todoEdgeCursor(current.value, direction)
    if (cursor === null) return
    const page = yield* readPage({
      filter,
      cursor,
      direction,
      limit: TODO_PAGE_SIZE,
    })
    get.set(todoFeedAtom, (state) =>
      AsyncResult.isSuccess(state.window) &&
      state.window.value.filter === filter &&
      todoEdgeCursor(state.window.value, direction) === cursor
        ? addTodoPage(state, page, direction)
        : state
    )
  })
)

/**
 * Switches the filter: resets the window and cancels its in-flight page load. Refresh does the
 * same with `Atom.Reset` on `loadTodoPageAtom` and a refresh of `todoFeedAtom`.
 */
export const setTodoFilterAtom = Atom.writable(
  (get) => get(filterAtom),
  (ctx, filter: TodoFilter) => {
    ctx.set(loadTodoPageAtom, Atom.Reset)
    ctx.set(filterAtom, filter)
  }
)

/** A row as shown: its confirmed value, or its pending change's value; null when absent. */
export const todoRowAtom = Atom.family((id: TodoId) =>
  Atom.optimistic(
    Atom.make(
      (get): Todo | null => get(todoFeedAtom).rows.get(id)?.todo ?? null
    )
  )
)

/**
 * Saves one change, merges the server's answer into the feed and shows the merged row as the
 * transition's result; nothing is refetched. `show` sets the row's value directly because the
 * transition's closing refresh of the derived source changes nothing when the cache already
 * holds the result.
 */
const saveRow = (id: TodoId, show: (todo: Todo | null) => void) =>
  Atom.fn(
    Effect.fnUntraced(function* (change: TodoRowChange, get: Atom.FnContext) {
      const saved = yield* Effect.tryPromise({
        try: async () => {
          switch (change._tag) {
            case "Create":
              return createTodo({ data: { id, title: change.title } })
            case "SetCompleted":
              return setTodoCompleted({
                data: { id, completed: change.completed },
              })
            case "Delete":
              await deleteTodo({ data: { id } })
              return null
          }
        },
        catch: () =>
          new TodoChangeFailed({
            change,
            message: "The change could not be saved.",
          }),
      }).pipe(
        // The failure lives in the feed, not this atom, so it outlives the row's component.
        Effect.tapError((failure) =>
          Effect.sync(() =>
            get.set(todoFeedAtom, (state) => ({
              ...state,
              failures: new Map(state.failures).set(id, failure),
            }))
          )
        )
      )
      get.set(todoFeedAtom, (state) =>
        change._tag === "Create" && saved
          ? confirmTodoCreated(state, saved)
          : confirmTodoChanged(state, id, saved)
      )
      show(get(todoFeedAtom).rows.get(id)?.todo ?? null)
    })
  )

/**
 * Changes one row optimistically. Each row owns its transition, so rows save concurrently and a
 * failure rolls back only its own row.
 */
export const changeTodoRowAtom = Atom.family((id: TodoId) =>
  todoRowAtom(id).pipe(
    Atom.optimisticFn({
      reducer: (current, change: TodoRowChange): Todo | null => {
        switch (change._tag) {
          case "Create":
            // Position and version arrive with the confirmation.
            return {
              id,
              title: change.title,
              completed: false,
              seq: Number.MAX_SAFE_INTEGER,
              version: 0,
            }
          case "SetCompleted":
            return current && { ...current, completed: change.completed }
          case "Delete":
            return null
        }
      },
      fn: (show) => saveRow(id, show),
    })
  )
)

const withoutFailure = <TError>(state: TodoFeedState<TError>, id: TodoId) => ({
  ...state,
  failures: new Map([...state.failures].filter(([failed]) => failed !== id)),
})

/** A row's failed change, kept until retried, dismissed or the row leaves the window. */
export const todoRowFailureAtom = Atom.family((id: TodoId) =>
  Atom.make((get) => {
    const failure = get(todoFeedAtom).failures.get(id)
    // Plain fields: an error is also an Effect, which `Atom.make` would run.
    return failure instanceof TodoChangeFailed
      ? { message: failure.message, change: failure.change }
      : undefined
  })
)

/** Row changes in flight, counted by `submitTodoRowChange` from submit to settle. */
const pendingTodoRowChangesAtom = Atom.make(0).pipe(Atom.keepAlive)

/** Whether any row change is saving, for the page-wide status. */
export const anyTodoRowSavingAtom = Atom.make(
  (get) => get(pendingTodoRowChangesAtom) > 0
)

/**
 * Submits one row's change unless one is already pending. The row and its change stay mounted
 * until the change settles, even while the row is filtered away or evicted, so it can finish.
 */
export const submitTodoRowChange = (
  registry: AtomRegistry,
  id: TodoId,
  change: TodoRowChange
) => {
  const changeAtom = changeTodoRowAtom(id)
  if (registry.get(changeAtom).waiting) return
  if (registry.get(todoFeedAtom).failures.has(id))
    registry.set(todoFeedAtom, (state) => withoutFailure(state, id))
  const unmountRow = registry.mount(todoRowAtom(id))
  const unmountChange = registry.mount(changeAtom)
  registry.update(pendingTodoRowChangesAtom, (count) => count + 1)
  registry.set(changeAtom, change)
  const stop = registry.subscribe(changeAtom, (result) => {
    if (result.waiting) return
    stop()
    unmountChange()
    registry.update(pendingTodoRowChangesAtom, (count) => count - 1)
    unmountRow()
  })
}

/** Creates a todo on top of the list; the browser generates its ID. */
export const createTodoRow = (
  registry: AtomRegistry,
  input: { readonly id: TodoId; readonly title: string }
) => {
  registry.set(todoFeedAtom, (state) => ({
    ...state,
    creating: [input.id, ...state.creating],
  }))
  submitTodoRowChange(registry, input.id, {
    _tag: "Create",
    title: input.title,
  })
}

/** Drops a failed creation for good. */
export const dismissTodoCreate = (registry: AtomRegistry, id: TodoId) => {
  registry.set(changeTodoRowAtom(id), Atom.Reset)
  registry.set(todoFeedAtom, (state) => ({
    ...withoutFailure(state, id),
    creating: state.creating.filter((created) => created !== id),
  }))
}

/** The IDs to show: pending creations, then the window's page IDs, through `visibleTodoIds`. */
export const visibleTodoIdsAtom = Atom.make((get) => {
  const state = get(todoFeedAtom)
  return AsyncResult.map(state.window, (window) =>
    visibleTodoIds(state, window, (id) => get(todoRowAtom(id)))
  )
})
