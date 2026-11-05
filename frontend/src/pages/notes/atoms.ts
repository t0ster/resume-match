/**
 * Effect Atom state for /notes: the bounded list feed plus the selected note's detail.
 * Per-note `Atom.optimistic` + `optimisticFn`: a change shows in the list and editor at once and
 * rolls back only that note on failure; a note's controls are disabled while its own change
 * (Update, SetTag, Delete) saves. Every response (page, detail read, confirmed change) merges into
 * the feed's per-note cache under one version rule, so a late read cannot undo a saved change.
 */
import * as Data from "effect/Data"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import type { AtomRegistry } from "effect/reactivity/AtomRegistry"
import {
  listNotesOutputSchema,
  noteFilterSchema,
  noteSchema,
  noteSnippet,
  noteTagSchema,
  summarizeNote,
} from "@repo/backend/notes/schema"
import type {
  CreateNoteInput,
  ListNotesInput,
  Note,
  NoteFilter,
  NoteId,
  NoteSummary,
  NoteTag,
  SetNoteTagInput,
  UpdateNoteInput,
} from "@repo/backend/notes/schema"
import {
  createNote,
  deleteNote,
  getNote,
  listNotes,
  setNoteTag,
  updateNote,
} from "#pages/notes/api/notes.functions.ts"
import {
  addNotePage,
  applyNoteFirstPage,
  applyNoteRead,
  cachedSummary,
  confirmNote,
  confirmNoteCreated,
  emptyCachedNote,
  emptyNoteFeed,
  freshNote,
  NOTE_PAGE_SIZE,
  noteEdgeCursor,
  pruneNoteCache,
  visibleNoteIds,
} from "#pages/notes/lib/note-feed.ts"
import type {
  CachedNote,
  NoteFeedState,
  NoteLoadDirection,
} from "#pages/notes/lib/note-feed.ts"

/** A list or detail read failed; serializable so an SSR failure hydrates as one. */
export class NotesReadFailed extends Schema.TaggedError<NotesReadFailed>()(
  "NotesReadFailed",
  { message: Schema.String }
) {}

type Payload<T> = Omit<T, "userId" | "id">

/** A note change; payloads are the server inputs without user and ID, kept whole for retries. */
export type NoteChange =
  | ({ readonly _tag: "Create" } & Payload<CreateNoteInput>)
  | ({ readonly _tag: "Update" } & Payload<UpdateNoteInput>)
  | ({ readonly _tag: "SetTag" } & Payload<SetNoteTagInput>)
  | { readonly _tag: "Delete" }

/** A note's change failed; carries the change for retry. */
class NoteChangeFailed extends Data.TaggedError("NoteChangeFailed")<{
  readonly message: string
  readonly change: NoteChange
}> {}

type Feed = NoteFeedState<NotesReadFailed>

/** Reads one page; interrupting the read aborts the server-function request. */
const readPage = (data: Omit<ListNotesInput, "userId">) =>
  Effect.tryPromise({
    try: (signal) => listNotes({ data, signal }),
    catch: () => new NotesReadFailed({ message: "Notes could not be loaded." }),
  })

/** The filter the window reads; changing it resets the window. */
const filterAtom = Atom.make<NoteFilter>("all")

/** The selected note (`?note=`), set by the page; the cache retains it while selected. */
export const selectedNoteAtom = Atom.make<NoteId | undefined>(undefined).pipe(
  Atom.keepAlive
)

const retained = (selected: NoteId | undefined) =>
  new Set(selected ? [selected] : [])

/**
 * The newest page of the current filter. SSR reads it in the route loader and hydrates it, so
 * the browser skips the initial read. A filter change re-reads it, interrupting an obsolete read.
 */
export const noteFirstPageAtom = Atom.make((get) => {
  // Read outside the effect: a hydrated value skips the run, but must still track the filter.
  const filter = get(filterAtom)
  return readPage({ filter, direction: "next", limit: NOTE_PAGE_SIZE }).pipe(
    Effect.map((page) => ({ filter, page }))
  )
}).pipe(
  Atom.keepAlive,
  Atom.serializable({
    key: "notes/first-page",
    skipInitialRun: true,
    schema: AsyncResult.Schema({
      success: Schema.Struct({
        filter: noteFilterSchema,
        page: listNotesOutputSchema,
      }),
      error: NotesReadFailed,
    }),
  })
)

/**
 * The feed: the window, the per-note cache, pending changes and creations, failed changes. Each
 * (re)read first page starts a fresh window over the kept cache; loads, reads and mutation results
 * merge into it (`NoteFeedState`). While a re-read is waiting, the current window stays, marked
 * waiting. Kept alive like its seed. Refreshing it re-reads the first page.
 */
export const noteFeedAtom: Atom.Writable<Feed, (state: Feed) => Feed> =
  Atom.writable(
    (get): Feed => {
      const state = Option.getOrElse(
        get.self<Feed>(),
        (): Feed => emptyNoteFeed
      )
      const result = get(noteFirstPageAtom)
      if (AsyncResult.isInitial(result))
        return { ...state, window: AsyncResult.initial(true) }
      if (result.waiting && AsyncResult.isSuccess(state.window))
        return { ...state, window: AsyncResult.waiting(state.window) }
      if (AsyncResult.isFailure(result))
        return { ...state, window: AsyncResult.failure(result.cause) }
      const next = applyNoteFirstPage(
        state,
        result.value.filter,
        result.value.page
      )
      return pruneNoteCache(
        result.waiting
          ? { ...next, window: AsyncResult.waiting(next.window) }
          : next,
        retained(get.once(selectedNoteAtom))
      )
    },
    (ctx, update: (state: Feed) => Feed) =>
      ctx.setSelf(
        pruneNoteCache(
          update(ctx.get(noteFeedAtom)),
          retained(ctx.get(selectedNoteAtom))
        )
      ),
    (refresh) => refresh(noteFirstPageAtom)
  ).pipe(Atom.keepAlive)

/** The window alone, for status and paging. */
export const noteWindowAtom = Atom.make((get) => get(noteFeedAtom).window)

/** Loads the page beyond one edge of the window; `Atom.Reset` or a reset during the read discards it. */
export const loadNotePageAtom = Atom.fn(
  Effect.fnUntraced(function* (
    direction: NoteLoadDirection,
    get: Atom.FnContext
  ) {
    const current = get(noteFeedAtom).window
    if (!AsyncResult.isSuccess(current)) return
    const { filter } = current.value
    const cursor = noteEdgeCursor(current.value, direction)
    if (cursor === null) return
    const page = yield* readPage({
      filter,
      cursor,
      direction,
      limit: NOTE_PAGE_SIZE,
    })
    get.set(noteFeedAtom, (state) =>
      AsyncResult.isSuccess(state.window) &&
      state.window.value.filter === filter &&
      noteEdgeCursor(state.window.value, direction) === cursor
        ? addNotePage(state, direction, page)
        : state
    )
  })
)

/**
 * The tag filter: setting it resets the window and cancels its in-flight page load. Refresh does
 * the same with `Atom.Reset` on `loadNotePageAtom` and a refresh of `noteFeedAtom`.
 */
export const setNoteFilterAtom = Atom.writable(
  (get) => get(filterAtom),
  (ctx, filter: NoteFilter) => {
    ctx.set(loadNotePageAtom, Atom.Reset)
    ctx.set(filterAtom, filter)
  }
)

/** A note's confirmed cache entry. */
const cachedNoteAtom = Atom.family((id: NoteId) =>
  Atom.make((get): CachedNote | undefined => get(noteFeedAtom).notes.get(id))
)

/** A note as shown: its cache entry, or its pending change's value. */
const shownNoteAtom = Atom.family((id: NoteId) =>
  Atom.optimistic(cachedNoteAtom(id))
)

/** A list row as shown: its confirmed summary or its pending change's value; null when absent. */
export const noteSummaryAtom = Atom.family((id: NoteId) =>
  Atom.make((get): NoteSummary | null => cachedSummary(get(shownNoteAtom(id))))
)

/** IDs the list shows: pending creations, then the window's notes, through `visibleNoteIds`. */
export const visibleNoteIdsAtom = Atom.make((get) => {
  const state = get(noteFeedAtom)
  return AsyncResult.map(state.window, (window) =>
    visibleNoteIds(state, window, (id) => get(noteSummaryAtom(id)))
  )
})

/**
 * What the cache lacks for the editor: changes with the note's generation, its summary's version
 * and whether a full note at that version is cached, so the detail read reruns exactly then.
 */
const noteReadKeyAtom = Atom.family((id: NoteId) =>
  Atom.make((get) => {
    const entry = get(cachedNoteAtom(id))
    return `${entry?.generation ?? 0}:${entry?.summary?.version ?? 0}:${freshNote(entry) ? 1 : 0}`
  })
)

/**
 * The detail read: the cached full note when fresh, otherwise `getNote`, merged into the cache with
 * the generation it started at. Serializable per ID and hydrated, so a server-rendered selection
 * needs no second request; kept briefly after unmounting so the route loader's read survives until
 * the editor mounts it.
 */
const noteReadAtom = Atom.family((id: NoteId) =>
  Atom.make((get) => {
    // Read outside the effect: a hydrated value skips the run, but must still track the key.
    get(noteReadKeyAtom(id))
    const entry = get.once(cachedNoteAtom(id))
    const generation = entry?.generation ?? 0
    const cached = freshNote(entry)
    return Effect.gen(function* () {
      if (cached) return { generation, note: cached }
      const note = yield* Effect.tryPromise({
        try: (signal) => getNote({ data: { id }, signal }),
        catch: () =>
          new NotesReadFailed({ message: "The note could not be loaded." }),
      })
      get.set(noteFeedAtom, (state) =>
        applyNoteRead(state, id, generation, note)
      )
      return { generation, note }
    })
  }).pipe(
    Atom.setIdleTTL("30 seconds"),
    Atom.serializable({
      key: `notes/detail/${id}`,
      skipInitialRun: true,
      schema: AsyncResult.Schema({
        success: Schema.Struct({
          generation: Schema.Number,
          note: Schema.NullOr(noteSchema),
        }),
        error: NotesReadFailed,
      }),
    })
  )
)

/** The editor's view of a note. */
export type NoteDetail = Note | "not-found" | "deleted"

/**
 * The editor's note from the per-note cache: read via `getNote` (serializable per ID,
 * `notes/detail/<id>`, SSR-hydrated) whenever the cache holds no full note at the summary's
 * version (first selection, after a newer summary, after eviction), merged with `applyNoteRead`.
 * "not-found" for a not-found read, "deleted" after a confirmed deletion. The selected note is
 * retained in the cache while selected. Refreshing it repeats the read.
 */
export const noteDetailAtom = Atom.family((id: NoteId) =>
  Atom.readable(
    (get): AsyncResult.AsyncResult<NoteDetail, NotesReadFailed> => {
      const shown = get(shownNoteAtom(id))
      if (shown?.deleted) return AsyncResult.success("deleted")
      const note = freshNote(shown)
      if (note) return AsyncResult.success(note)
      if (get(cachedNoteAtom(id))?.notFound)
        return AsyncResult.success("not-found")
      const read = get(noteReadAtom(id))
      // A rerunning read still holds the previous note: never shown as current.
      if (read.waiting) return AsyncResult.initial(true)
      return AsyncResult.map(read, (r): NoteDetail => r.note ?? "not-found")
    },
    (refresh) => refresh(noteReadAtom(id))
  )
)

/** Tags with one tag applied or removed, in catalog order. */
const toggled = (
  tags: ReadonlyArray<NoteTag>,
  tag: NoteTag,
  present: boolean
): ReadonlyArray<NoteTag> =>
  noteTagSchema.literals.filter((t) => (t === tag ? present : tags.includes(t)))

/** A change applied to a shown entry; position and version arrive with the confirmation. */
const applyChange = (
  id: NoteId,
  current: CachedNote | undefined,
  change: NoteChange
): CachedNote | undefined => {
  const entry = current ?? emptyCachedNote
  switch (change._tag) {
    case "Create": {
      const now = DateTime.nowUnsafe()
      const note: Note = {
        id,
        title: change.title,
        body: change.body,
        tags: change.tags,
        createdAt: now,
        updatedAt: now,
        seq: Number.MAX_SAFE_INTEGER,
        version: 0,
      }
      return { ...entry, summary: summarizeNote(note), note }
    }
    case "Update":
      return {
        ...entry,
        summary: entry.summary && {
          ...entry.summary,
          title: change.title,
          snippet: noteSnippet(change.body),
        },
        note: entry.note && {
          ...entry.note,
          title: change.title,
          body: change.body,
        },
      }
    case "SetTag": {
      const { tag, present } = change
      return {
        ...entry,
        summary: entry.summary && {
          ...entry.summary,
          tags: toggled(entry.summary.tags, tag, present),
        },
        note: entry.note && {
          ...entry.note,
          tags: toggled(entry.note.tags, tag, present),
        },
      }
    }
    case "Delete":
      return { ...entry, deleted: true }
  }
}

/**
 * Saves one change, merges the server's answer into the feed and shows the merged entry as the
 * transition's result; nothing is refetched. `show` sets the value directly because the
 * transition's closing refresh of the derived source changes nothing when the cache already
 * holds the result.
 */
const saveNote = (id: NoteId, show: (entry: CachedNote | undefined) => void) =>
  Atom.fn(
    Effect.fnUntraced(function* (change: NoteChange, get: Atom.FnContext) {
      const saved = yield* Effect.tryPromise({
        try: async (): Promise<Note | null> => {
          switch (change._tag) {
            case "Create": {
              const { _tag, ...payload } = change
              return createNote({ data: { id, ...payload } })
            }
            case "Update":
              return updateNote({
                data: { id, title: change.title, body: change.body },
              })
            case "SetTag":
              return setNoteTag({
                data: { id, tag: change.tag, present: change.present },
              })
            case "Delete":
              await deleteNote({ data: { id } })
              return null
          }
        },
        catch: () =>
          new NoteChangeFailed({
            change,
            message: "The change could not be saved.",
          }),
      }).pipe(
        // The failure lives in the feed, not this atom, so it outlives the editor.
        Effect.tapError((failure) =>
          Effect.sync(() =>
            get.set(noteFeedAtom, (state) => ({
              ...state,
              failures: new Map(state.failures).set(id, failure),
            }))
          )
        )
      )
      get.set(noteFeedAtom, (state) =>
        change._tag === "Create" && saved
          ? confirmNoteCreated(state, saved)
          : confirmNote(state, id, saved)
      )
      show(get(noteFeedAtom).notes.get(id))
    })
  )

/**
 * Applies a change optimistically to the note's summary and detail. Each note owns its transition,
 * so notes save concurrently and a failure rolls back only its own note.
 */
export const changeNoteAtom = Atom.family((id: NoteId) =>
  shownNoteAtom(id).pipe(
    Atom.optimisticFn({
      reducer: (current, change: NoteChange) =>
        applyChange(id, current, change),
      fn: (show) => saveNote(id, show),
    })
  )
)

/** A note's failed change and its input, kept until retried or dismissed; drives the editor's error + Retry. */
export const noteFailureAtom = Atom.family((id: NoteId) =>
  Atom.make((get) => {
    const failure = get(noteFeedAtom).failures.get(id)
    // Plain fields: an error is also an Effect, which `Atom.make` would run.
    return failure instanceof NoteChangeFailed
      ? { message: failure.message, change: failure.change }
      : undefined
  })
)

/** Whether a note's creation is unconfirmed (pending or failed); such a note is read-only. */
export const noteCreatingAtom = Atom.family((id: NoteId) =>
  Atom.make((get) => get(noteFeedAtom).creating.includes(id))
)

/** Whether any note change is in flight (`submitNoteChange` to settle); part of the page's Loading badge. */
export const anyNoteSavingAtom = Atom.make(
  (get) => get(noteFeedAtom).pending.size > 0
)

const withoutFailure = (state: Feed, id: NoteId): Feed => ({
  ...state,
  failures: new Map([...state.failures].filter(([failed]) => failed !== id)),
})

const withPending = (state: Feed, id: NoteId, pending: boolean): Feed => {
  const next = new Set(state.pending)
  if (pending) next.add(id)
  else next.delete(id)
  return { ...state, pending: next }
}

/**
 * Submits a change unless one is pending for that note or, for anything but its Create, the note's
 * creation is unconfirmed. The note and its change stay mounted until the change settles, even
 * after the editor or row unmounts, so it can finish. A server-rendered read the cache never merged
 * is merged first, so the change applies to the full note.
 */
export const submitNoteChange = (
  registry: AtomRegistry,
  id: NoteId,
  change: NoteChange
) => {
  const changeAtom = changeNoteAtom(id)
  if (registry.get(changeAtom).waiting) return
  // An unconfirmed creation is read-only: only its Create may be retried.
  if (
    change._tag !== "Create" &&
    registry.get(noteFeedAtom).creating.includes(id)
  )
    return
  if (
    change._tag !== "Create" &&
    !freshNote(registry.get(noteFeedAtom).notes.get(id))
  ) {
    const read = registry.get(noteReadAtom(id))
    if (AsyncResult.isSuccess(read) && read.value.note)
      registry.set(noteFeedAtom, (state) =>
        applyNoteRead(state, id, read.value.generation, read.value.note)
      )
  }
  registry.set(noteFeedAtom, (state) => ({
    ...withPending(withoutFailure(state, id), id, true),
    creating:
      change._tag === "Create" && !state.creating.includes(id)
        ? [id, ...state.creating]
        : state.creating,
  }))
  const unmountNote = registry.mount(shownNoteAtom(id))
  const unmountChange = registry.mount(changeAtom)
  registry.set(changeAtom, change)
  const stop = registry.subscribe(changeAtom, (result) => {
    if (result.waiting) return
    stop()
    registry.set(noteFeedAtom, (state) => withPending(state, id, false))
    unmountChange()
    unmountNote()
  })
}

/** Drops a failed change for good; a failed creation also leaves the list. */
export const dismissNoteFailure = (registry: AtomRegistry, id: NoteId) => {
  registry.set(changeNoteAtom(id), Atom.Reset)
  registry.set(noteFeedAtom, (state) => ({
    ...withoutFailure(state, id),
    creating: state.creating.filter((created) => created !== id),
  }))
}
