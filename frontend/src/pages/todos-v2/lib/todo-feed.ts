import * as AsyncResult from "effect/reactivity/AsyncResult"
import type {
  ListTodosInput,
  ListTodosOutput,
  Todo,
  TodoCursor,
  TodoFilter,
  TodoId,
} from "@repo/backend/todos/schema"

/** Rows per read and pages retained: the window holds at most 500 rows. */
export const TODO_PAGE_SIZE = 50
export const TODO_MAX_PAGES = 10
const MAX_ROWS = TODO_MAX_PAGES * TODO_PAGE_SIZE

export type TodoLoadDirection = ListTodosInput["direction"]

/**
 * One retained page, newest row first: a server page with its cursors, or rows created here (no
 * cursors). Page IDs are the window's membership.
 */
export interface TodoPage {
  readonly kind: "server" | "created"
  readonly ids: ReadonlyArray<TodoId>
  readonly before: TodoCursor | null
  readonly after: TodoCursor | null
}

/** The retained pages of one filter, newest first, and whether each end of the list is reached. */
export interface TodoWindow {
  readonly filter: TodoFilter
  readonly pages: ReadonlyArray<TodoPage>
  readonly atTop: boolean
  readonly atBottom: boolean
}

/** A confirmed row, or a tombstone (`todo: null`) once deleted; tombstones always win. */
export interface CachedTodoRow {
  readonly todo: Todo | null
  /** Confirmed by this client's own mutation: kept for the session. */
  readonly pinned: boolean
}

/**
 * The feed: confirmed row values by ID, the window, creations not yet confirmed and failed
 * changes. The cache outlives window resets, so stale reads cannot undo confirmed changes.
 */
export interface TodoFeedState<TError = unknown> {
  readonly rows: ReadonlyMap<TodoId, CachedTodoRow>
  readonly window: AsyncResult.AsyncResult<TodoWindow, TError>
  /** Creations not yet confirmed (pending or failed), newest first. */
  readonly creating: ReadonlyArray<TodoId>
  readonly failures: ReadonlyMap<TodoId, unknown>
}

export const emptyTodoFeed: TodoFeedState<never> = {
  rows: new Map(),
  window: AsyncResult.initial(),
  creating: [],
  failures: new Map(),
}

export const todoMatchesFilter = (filter: TodoFilter, todo: Todo) =>
  filter === "all" || todo.completed === (filter === "completed")

/** Merges a server copy of a row: a tombstone wins, otherwise the higher version. */
const merge = (
  rows: Map<TodoId, CachedTodoRow>,
  todo: Todo | null,
  id: TodoId,
  pinned: boolean
) => {
  const cached = rows.get(id)
  if (cached && cached.todo === null) return
  if (todo && cached?.todo && cached.todo.version >= todo.version) {
    if (pinned) rows.set(id, { ...cached, pinned })
    return
  }
  rows.set(id, { todo, pinned: pinned || (cached?.pinned ?? false) })
}

const seqOf = (rows: ReadonlyMap<TodoId, CachedTodoRow>, id: TodoId) =>
  rows.get(id)?.todo?.seq

const without = (
  pages: ReadonlyArray<TodoPage>,
  drop: (id: TodoId) => boolean
) => pages.map((page) => ({ ...page, ids: page.ids.filter((id) => !drop(id)) }))

/**
 * The page a row belongs in by its seq, or -1 outside the window: a server page whose range
 * holds it, the server page above a gap between two server pages, the top page above the top
 * while the list's first row is held, the bottom page below the bottom once the list's last row
 * is. Created pages cover only their own IDs: they may sit above evicted server rows.
 */
const pageFor = (
  rows: ReadonlyMap<TodoId, CachedTodoRow>,
  window: TodoWindow,
  seq: number
) => {
  const held = window.pages.flatMap((page, index) => {
    if (page.kind === "created") return []
    const seqs = page.ids.flatMap((id) => seqOf(rows, id) ?? [])
    return seqs.length
      ? [{ min: Math.min(...seqs), max: Math.max(...seqs), index }]
      : []
  })
  if (!held.length) return window.atTop && window.atBottom ? 0 : -1
  if (seq > held[0].max) return window.atTop ? 0 : -1
  for (const [i, range] of held.entries()) {
    const below = held.at(i + 1)
    if (seq >= range.min || (below && seq > below.max)) return range.index
  }
  return window.atBottom ? window.pages.length - 1 : -1
}

/** Puts one row where its confirmed value belongs: in its page, or out of the window. */
const place = (
  state: TodoFeedState,
  window: TodoWindow,
  id: TodoId
): TodoWindow => {
  const todo = state.rows.get(id)?.todo ?? null
  const present = window.pages.some((page) => page.ids.includes(id))
  if (!todo || !todoMatchesFilter(window.filter, todo)) {
    return present
      ? { ...window, pages: without(window.pages, (x) => x === id) }
      : window
  }
  if (present) return window
  const index = pageFor(state.rows, window, todo.seq)
  if (index === -1) return window
  return {
    ...window,
    pages: window.pages.map((page, i) => {
      if (i !== index) return page
      const at = page.ids.findIndex(
        (x) => (seqOf(state.rows, x) ?? 0) < todo.seq
      )
      return {
        ...page,
        ids:
          at === -1
            ? [...page.ids, id]
            : [...page.ids.slice(0, at), id, ...page.ids.slice(at)],
      }
    }),
  }
}

/** Evicts whole pages at one edge past 10 pages or 500 rows, keeping one page. */
const bound = (window: TodoWindow, evict: "top" | "bottom"): TodoWindow => {
  let { pages, atTop, atBottom } = window
  const size = () => pages.reduce((sum, page) => sum + page.ids.length, 0)
  while (
    pages.length > 1 &&
    (pages.length > TODO_MAX_PAGES || size() > MAX_ROWS)
  ) {
    if (evict === "top") [pages, atTop] = [pages.slice(1), false]
    else [pages, atBottom] = [pages.slice(0, -1), false]
  }
  return { ...window, pages, atTop, atBottom }
}

/**
 * Finishes a window change: places this client's own confirmed rows a stale read missed, bounds
 * the window, and drops cached rows and failures that left it.
 */
const settle = <TError>(
  state: TodoFeedState<TError>,
  window: TodoWindow,
  evict: "top" | "bottom",
  waiting = false
): TodoFeedState<TError> => {
  let placed = window
  for (const [id, row] of state.rows)
    if (row.pinned) placed = place(state, placed, id)
  const bounded = bound(placed, evict)
  const retained = new Set([
    ...bounded.pages.flatMap((page) => page.ids),
    ...state.creating,
  ])
  return {
    ...state,
    window: AsyncResult.success(bounded, { waiting }),
    rows: new Map(
      [...state.rows].filter(([id, row]) => row.pinned || retained.has(id))
    ),
    failures: new Map([...state.failures].filter(([id]) => retained.has(id))),
  }
}

/** Merges a read's rows; the page holds those whose merged value still matches the filter. */
const readPage = (
  rows: Map<TodoId, CachedTodoRow>,
  filter: TodoFilter,
  output: ListTodosOutput
): TodoPage => {
  for (const todo of output.items) merge(rows, todo, todo.id, false)
  const ids = output.items.flatMap(({ id }) => {
    const todo = rows.get(id)?.todo
    return todo && todoMatchesFilter(filter, todo) ? [id] : []
  })
  return { kind: "server", ids, before: output.before, after: output.after }
}

/**
 * Applies a (re)read first page: a fresh window over the kept cache. While a re-read is
 * waiting, the current window stays, marked waiting.
 */
export const applyTodoFirstPage = <TError>(
  state: TodoFeedState<TError>,
  result: AsyncResult.AsyncResult<
    { readonly filter: TodoFilter; readonly page: ListTodosOutput },
    TError
  >
): TodoFeedState<TError> => {
  if (AsyncResult.isInitial(result))
    return { ...state, window: AsyncResult.initial(true) }
  if (result.waiting && AsyncResult.isSuccess(state.window)) {
    return { ...state, window: AsyncResult.waiting(state.window) }
  }
  if (AsyncResult.isFailure(result))
    return { ...state, window: AsyncResult.failure(result.cause) }
  const { filter, page } = result.value
  const rows = new Map(state.rows)
  const first = readPage(rows, filter, page)
  const window = {
    filter,
    pages: [first],
    atTop: true,
    atBottom: page.after === null,
  }
  return settle({ ...state, rows }, window, "bottom", result.waiting)
}

/** The cursor a load in `direction` reads from; null when that end is reached. */
export const todoEdgeCursor = (
  window: TodoWindow,
  direction: TodoLoadDirection
): TodoCursor | null => {
  if (direction === "next") {
    const bottom = window.pages.at(-1)
    return window.atBottom || bottom?.kind !== "server" ? null : bottom.after
  }
  return window.atTop
    ? null
    : (window.pages.find((page) => page.kind === "server")?.before ?? null)
}

/**
 * Adds a loaded page at the edge it was read from (newer pages go below created pages) and
 * evicts at the opposite edge. An empty page adds nothing and only marks that end reached.
 */
export const addTodoPage = <TError>(
  state: TodoFeedState<TError>,
  output: ListTodosOutput,
  direction: TodoLoadDirection
): TodoFeedState<TError> => {
  if (!AsyncResult.isSuccess(state.window)) return state
  const window = state.window.value
  const reached =
    direction === "next"
      ? { atBottom: window.atBottom || output.after === null }
      : { atTop: window.atTop || output.before === null }
  if (!output.items.length)
    return settle(state, { ...window, ...reached }, "bottom")
  const rows = new Map(state.rows)
  const page = readPage(rows, window.filter, output)
  const incoming = new Set(page.ids)
  const others = without(window.pages, (id) => incoming.has(id)).filter(
    (other) => other.kind === "server" || other.ids.length
  )
  const at =
    direction === "next"
      ? others.length
      : Math.max(
          0,
          others.findIndex((other) => other.kind === "server")
        )
  return settle(
    { ...state, rows },
    {
      ...window,
      ...reached,
      pages: [...others.slice(0, at), page, ...others.slice(at)],
    },
    direction === "next" ? "top" : "bottom"
  )
}

/** Records a confirmed change of a row this client mutated, moving it in or out of the window. */
export const confirmTodoChanged = <TError>(
  state: TodoFeedState<TError>,
  id: TodoId,
  todo: Todo | null
): TodoFeedState<TError> => {
  const rows = new Map(state.rows)
  merge(rows, todo, id, true)
  const next = { ...state, rows }
  if (!AsyncResult.isSuccess(state.window)) return next
  return settle(
    next,
    place(next, state.window.value, id),
    "bottom",
    state.window.waiting
  )
}

/** Records a confirmed creation in a created page on top, at most `TODO_PAGE_SIZE` rows each. */
export const confirmTodoCreated = <TError>(
  state: TodoFeedState<TError>,
  todo: Todo
): TodoFeedState<TError> => {
  const rows = new Map(state.rows)
  merge(rows, todo, todo.id, true)
  const next = {
    ...state,
    rows,
    creating: state.creating.filter((id) => id !== todo.id),
  }
  if (!AsyncResult.isSuccess(state.window)) return next
  const window = state.window.value
  const top = window.pages.at(0)
  const pages =
    top?.kind === "created" && top.ids.length < TODO_PAGE_SIZE
      ? [{ ...top, ids: [todo.id, ...top.ids] }, ...window.pages.slice(1)]
      : [
          {
            kind: "created" as const,
            ids: [todo.id],
            before: null,
            after: null,
          },
          ...window.pages,
        ]
  return settle(next, { ...window, pages }, "bottom", state.window.waiting)
}

/**
 * The visible row IDs: creations not yet confirmed, then the window's page IDs, each through
 * its optimistic value (`shown`) and the filter.
 */
export const visibleTodoIds = (
  state: TodoFeedState,
  window: TodoWindow,
  shown: (id: TodoId) => Todo | null
): Array<TodoId> => {
  const creating = state.creating.filter((id) => {
    const todo = shown(id)
    return todo
      ? todoMatchesFilter(window.filter, todo)
      : state.failures.has(id)
  })
  const members = window.pages
    .flatMap((page) => page.ids)
    .filter((id) => {
      const todo = shown(id)
      return todo !== null && todoMatchesFilter(window.filter, todo)
    })
  return [...new Set([...creating, ...members])]
}
