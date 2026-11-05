import * as AsyncResult from "effect/reactivity/AsyncResult"
import { summarizeNote } from "@repo/backend/notes/schema"
import type {
  ListNotesInput,
  ListNotesOutput,
  Note,
  NoteCursor,
  NoteFilter,
  NoteId,
  NoteSummary,
} from "@repo/backend/notes/schema"

/** Rows per read and pages retained: the window holds at most 500 rows. */
export const NOTE_PAGE_SIZE = 50
export const NOTE_MAX_PAGES = 10
const MAX_ROWS = NOTE_MAX_PAGES * NOTE_PAGE_SIZE

export type NoteLoadDirection = ListNotesInput["direction"]

/**
 * One retained page, newest row first: a server page with its cursors, or notes created here (no
 * cursors). Page IDs are the window's membership.
 */
export interface NotePage {
  readonly kind: "server" | "created"
  readonly ids: ReadonlyArray<NoteId>
  readonly before: NoteCursor | null
  readonly after: NoteCursor | null
}

/** The retained pages of one filter, newest first, and whether each end of the list is reached. */
export interface NoteWindow {
  readonly filter: NoteFilter
  readonly pages: ReadonlyArray<NotePage>
  readonly atTop: boolean
  readonly atBottom: boolean
}

/**
 * One note as known here. `deleted` is set only by a confirmed deletion and always wins.
 * `summary` and `note` each keep the highest version seen: a newer summary drops an older `note`
 * (the editor rereads it); a full note at or above the summary's version also replaces the summary.
 * `notFound` records a detail read that found nothing, never a deletion. `generation` increments
 * with every confirmed change of this note; a detail read started at an older generation is ignored.
 * `own` marks this client's confirmations (kept for the session).
 */
export interface CachedNote {
  readonly summary: NoteSummary | undefined
  readonly note: Note | undefined
  readonly deleted: boolean
  readonly notFound: boolean
  readonly generation: number
  readonly own: boolean
}

/**
 * The feed: the window, the per-note cache, pending changes, pending creations and failures. The
 * cache outlives window resets, so stale reads cannot undo confirmed changes.
 */
export interface NoteFeedState<TError = unknown> {
  readonly window: AsyncResult.AsyncResult<NoteWindow, TError>
  readonly notes: ReadonlyMap<NoteId, CachedNote>
  /** Notes with a change in flight; they take part in membership by their shown summary. */
  readonly pending: ReadonlySet<NoteId>
  /** Creations not yet confirmed (pending or failed), newest first. */
  readonly creating: ReadonlyArray<NoteId>
  /** Failed changes, kept until retried or dismissed, regardless of list membership. */
  readonly failures: ReadonlyMap<NoteId, unknown>
}

export const emptyNoteFeed: NoteFeedState<never> = {
  window: AsyncResult.initial(),
  notes: new Map(),
  pending: new Set(),
  creating: [],
  failures: new Map(),
}

/** A note not known yet. */
export const emptyCachedNote: CachedNote = {
  summary: undefined,
  note: undefined,
  deleted: false,
  notFound: false,
  generation: 0,
  own: false,
}

/** Whether a summary belongs in a filter: `all`, or it carries the tag. */
export const noteMatchesFilter = (filter: NoteFilter, summary: NoteSummary) =>
  filter === "all" || summary.tags.includes(filter)

/** The summary a list shows for an entry; null once deleted or never read. */
export const cachedSummary = (entry: CachedNote | undefined) =>
  entry && !entry.deleted ? (entry.summary ?? null) : null

/** The entry's full note when it is at least as new as its summary; the editor rereads otherwise. */
export const freshNote = (entry: CachedNote | undefined) =>
  entry?.note &&
  !entry.deleted &&
  (!entry.summary || entry.note.version >= entry.summary.version)
    ? entry.note
    : undefined

/** Merges a summary under the version rule; a newer one drops an older full note. */
const withSummary = (entry: CachedNote, summary: NoteSummary): CachedNote => {
  if (entry.deleted) return entry
  if (entry.summary && entry.summary.version >= summary.version) return entry
  return {
    ...entry,
    summary,
    notFound: false,
    note:
      entry.note && entry.note.version < summary.version
        ? undefined
        : entry.note,
  }
}

/** Merges a full note under the version rule; at or above the summary's version it replaces it. */
const withNote = (entry: CachedNote, note: Note): CachedNote => {
  if (entry.deleted) return entry
  const fresher = !entry.note || note.version > entry.note.version
  const next = { ...entry, notFound: false, note: fresher ? note : entry.note }
  return !entry.summary || note.version >= entry.summary.version
    ? { ...next, summary: summarizeNote(note) }
    : next
}

const update = <TError>(
  state: NoteFeedState<TError>,
  id: NoteId,
  f: (entry: CachedNote) => CachedNote
): NoteFeedState<TError> => ({
  ...state,
  notes: new Map(state.notes).set(
    id,
    f(state.notes.get(id) ?? emptyCachedNote)
  ),
})

const seqOf = (notes: ReadonlyMap<NoteId, CachedNote>, id: NoteId) =>
  cachedSummary(notes.get(id))?.seq

const without = (
  pages: ReadonlyArray<NotePage>,
  drop: (id: NoteId) => boolean
) => pages.map((page) => ({ ...page, ids: page.ids.filter((id) => !drop(id)) }))

/**
 * The page a note belongs in by its seq, or -1 outside the window: a server page whose range
 * holds it, the server page above a gap between two server pages, the top page above the top
 * while the list's first note is held, the bottom page below the bottom once the list's last note
 * is. Created pages cover only their own IDs: they may sit above evicted server notes.
 */
const pageFor = (
  notes: ReadonlyMap<NoteId, CachedNote>,
  window: NoteWindow,
  seq: number
) => {
  const held = window.pages.flatMap((page, index) => {
    if (page.kind === "created") return []
    const seqs = page.ids.flatMap((id) => seqOf(notes, id) ?? [])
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

/** Puts one note where `summary` says it belongs: in its page, or out of the window. */
const place = (
  notes: ReadonlyMap<NoteId, CachedNote>,
  window: NoteWindow,
  id: NoteId,
  summary: NoteSummary | null
): NoteWindow => {
  const present = window.pages.some((page) => page.ids.includes(id))
  if (!summary || !noteMatchesFilter(window.filter, summary)) {
    return present
      ? { ...window, pages: without(window.pages, (x) => x === id) }
      : window
  }
  if (present) return window
  const index = pageFor(notes, window, summary.seq)
  if (index === -1) return window
  return {
    ...window,
    pages: window.pages.map((page, i) => {
      if (i !== index) return page
      const at = page.ids.findIndex((x) => (seqOf(notes, x) ?? 0) < summary.seq)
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
const bound = (window: NoteWindow, evict: "top" | "bottom"): NoteWindow => {
  let { pages, atTop, atBottom } = window
  const size = () => pages.reduce((sum, page) => sum + page.ids.length, 0)
  while (
    pages.length > 1 &&
    (pages.length > NOTE_MAX_PAGES || size() > MAX_ROWS)
  ) {
    if (evict === "top") [pages, atTop] = [pages.slice(1), false]
    else [pages, atBottom] = [pages.slice(0, -1), false]
  }
  return { ...window, pages, atTop, atBottom }
}

/**
 * Finishes a window change: places this client's own confirmed notes a stale read missed and
 * bounds the window. The cache is pruned separately (`pruneNoteCache`).
 */
const settle = <TError>(
  state: NoteFeedState<TError>,
  window: NoteWindow,
  evict: "top" | "bottom",
  waiting = false
): NoteFeedState<TError> => {
  let placed = window
  for (const [id, entry] of state.notes)
    if (entry.own) placed = place(state.notes, placed, id, cachedSummary(entry))
  return {
    ...state,
    window: AsyncResult.success(bound(placed, evict), { waiting }),
  }
}

/**
 * Cache retention: entries leave the cache when their page is evicted, except own confirmations,
 * pending notes, failed notes and the selected note (`retain`), which stay regardless of the window.
 */
export const pruneNoteCache = <TError>(
  state: NoteFeedState<TError>,
  retain: ReadonlySet<NoteId>
): NoteFeedState<TError> => {
  const pages = AsyncResult.isSuccess(state.window)
    ? state.window.value.pages
    : []
  const kept = new Set([
    ...pages.flatMap((page) => page.ids),
    ...state.creating,
    ...state.pending,
    ...state.failures.keys(),
    ...retain,
  ])
  const notes = [...state.notes].filter(
    ([id, entry]) => entry.own || kept.has(id)
  )
  return notes.length === state.notes.size
    ? state
    : { ...state, notes: new Map(notes) }
}

/** Merges a read's summaries; the page holds those whose merged value still matches the filter. */
const readPage = (
  notes: Map<NoteId, CachedNote>,
  filter: NoteFilter,
  output: ListNotesOutput
): NotePage => {
  for (const summary of output.items)
    notes.set(
      summary.id,
      withSummary(notes.get(summary.id) ?? emptyCachedNote, summary)
    )
  const ids = output.items.flatMap(({ id }) => {
    const summary = cachedSummary(notes.get(id))
    return summary && noteMatchesFilter(filter, summary) ? [id] : []
  })
  return { kind: "server", ids, before: output.before, after: output.after }
}

/** Resets the window to a first page read with `filter`, keeping the cache and own confirmations. */
export const applyNoteFirstPage = <TError>(
  state: NoteFeedState<TError>,
  filter: NoteFilter,
  page: ListNotesOutput
): NoteFeedState<TError> => {
  const notes = new Map(state.notes)
  const first = readPage(notes, filter, page)
  const window = {
    filter,
    pages: [first],
    atTop: true,
    atBottom: page.after === null,
  }
  return settle({ ...state, notes }, window, "bottom")
}

/** The cursor a load in `direction` reads from; null when that end is reached. */
export const noteEdgeCursor = (
  window: NoteWindow,
  direction: NoteLoadDirection
): NoteCursor | null => {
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
export const addNotePage = <TError>(
  state: NoteFeedState<TError>,
  direction: NoteLoadDirection,
  output: ListNotesOutput
): NoteFeedState<TError> => {
  if (!AsyncResult.isSuccess(state.window)) return state
  const window = state.window.value
  const reached =
    direction === "next"
      ? { atBottom: window.atBottom || output.after === null }
      : { atTop: window.atTop || output.before === null }
  if (!output.items.length)
    return settle(state, { ...window, ...reached }, "bottom")
  const notes = new Map(state.notes)
  const page = readPage(notes, window.filter, output)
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
    { ...state, notes },
    {
      ...window,
      ...reached,
      pages: [...others.slice(0, at), page, ...others.slice(at)],
    },
    direction === "next" ? "top" : "bottom"
  )
}

/**
 * Merges a detail read started at `generation`: a note under the version rule, or null as
 * `notFound` (not a deletion). Ignored when the note's generation moved on since the read began.
 */
export const applyNoteRead = <TError>(
  state: NoteFeedState<TError>,
  id: NoteId,
  generation: number,
  note: Note | null
): NoteFeedState<TError> => {
  const entry = state.notes.get(id) ?? emptyCachedNote
  if (entry.generation !== generation || entry.deleted) return state
  return update(state, id, () =>
    note ? withNote(entry, note) : { ...entry, notFound: true }
  )
}

/** Moves a note in or out of the window by its confirmed summary, keeping the window's waiting. */
const replace = <TError>(
  state: NoteFeedState<TError>,
  id: NoteId
): NoteFeedState<TError> => {
  if (!AsyncResult.isSuccess(state.window)) return state
  return settle(
    state,
    place(
      state.notes,
      state.window.value,
      id,
      cachedSummary(state.notes.get(id))
    ),
    "bottom",
    state.window.waiting
  )
}

/** Merges a confirmed change and bumps the generation: the returned note, or null as a deletion. */
export const confirmNote = <TError>(
  state: NoteFeedState<TError>,
  id: NoteId,
  note: Note | null
): NoteFeedState<TError> =>
  replace(
    update(state, id, (entry) => ({
      ...(note ? withNote(entry, note) : { ...entry, deleted: true }),
      generation: entry.generation + 1,
      own: true,
    })),
    id
  )

/** Merges a confirmed creation into a created page on top, at most `NOTE_PAGE_SIZE` notes each. */
export const confirmNoteCreated = <TError>(
  state: NoteFeedState<TError>,
  note: Note
): NoteFeedState<TError> => {
  const next = {
    ...update(state, note.id, (entry) => ({
      ...withNote(entry, note),
      generation: entry.generation + 1,
      own: true,
    })),
    creating: state.creating.filter((id) => id !== note.id),
  }
  if (!AsyncResult.isSuccess(state.window)) return next
  const window = state.window.value
  const top = window.pages.at(0)
  const pages =
    top?.kind === "created" && top.ids.length < NOTE_PAGE_SIZE
      ? [{ ...top, ids: [note.id, ...top.ids] }, ...window.pages.slice(1)]
      : [
          {
            kind: "created" as const,
            ids: [note.id],
            before: null,
            after: null,
          },
          ...window.pages,
        ]
  return settle(next, { ...window, pages }, "bottom", state.window.waiting)
}

/**
 * IDs to show: pending creations, then page IDs plus pending notes placed by seq within the
 * retained server range, each through its shown summary (`shown`) and the filter.
 */
export const visibleNoteIds = (
  state: NoteFeedState,
  window: NoteWindow,
  shown: (id: NoteId) => NoteSummary | null
): ReadonlyArray<NoteId> => {
  const creating = state.creating.filter((id) => {
    const summary = shown(id)
    return summary
      ? noteMatchesFilter(window.filter, summary)
      : state.failures.has(id)
  })
  let placed = window
  for (const id of state.pending)
    if (!state.creating.includes(id))
      placed = place(state.notes, placed, id, shown(id))
  const members = placed.pages
    .flatMap((page) => page.ids)
    .filter((id) => {
      const summary = shown(id)
      return summary !== null && noteMatchesFilter(window.filter, summary)
    })
  return [...new Set([...creating, ...members])]
}
