import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import * as Cause from "effect/Cause"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import { NotebookPen, Plus } from "lucide-react"
import { useEffect } from "react"
import type { NoteId } from "@repo/backend/notes/schema"
import { Button } from "#components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import { Spinner } from "#components/ui/spinner"
import { NoteEditor } from "#pages/notes/ui/note-editor"
import { NoteList } from "#pages/notes/ui/note-list"
import { NoteTagFilter } from "#pages/notes/ui/note-tag-filter"
import { useDelayed } from "#pages/notes/ui/use-delayed.ts"
import {
  anyNoteSavingAtom,
  loadNotePageAtom,
  noteDetailAtom,
  noteFeedAtom,
  NotesReadFailed,
  noteWindowAtom,
  selectedNoteAtom,
  setNoteFilterAtom,
  visibleNoteIdsAtom,
} from "#pages/notes/atoms.ts"
import type { NoteDetail } from "#pages/notes/atoms.ts"
import { noteEdgeCursor } from "#pages/notes/lib/note-feed.ts"

const noDetailAtom = Atom.make(AsyncResult.initial<NoteDetail, never>())

const readFailureMessage = (cause: Cause.Cause<unknown>) => {
  const error = Cause.squash(cause)
  return error instanceof NotesReadFailed
    ? error.message
    : "Notes could not be loaded."
}

/**
 * Notes page: one delayed Loading… badge for all notes network activity, tag filter and
 * "New note" above the list on the left; the editor for `?note=` on the right. Selecting a row
 * navigates to `?note=<id>`; "New note" to `?note=new`; a saved new note replaces the URL with its ID;
 * a deleted note clears `?note`.
 */
export function NotesPage() {
  const { note } = useSearch({ from: "/notes" })
  const navigate = useNavigate({ from: "/notes" })
  const window = useAtomValue(noteWindowAtom)
  const visible = useAtomValue(visibleNoteIdsAtom)
  const filter = useAtomValue(setNoteFilterAtom)
  const setFilter = useAtomSet(setNoteFilterAtom)
  const loadResult = useAtomValue(loadNotePageAtom)
  const loadPage = useAtomSet(loadNotePageAtom)
  const retryLoad = useAtomRefresh(loadNotePageAtom)
  const refreshWindow = useAtomRefresh(noteFeedAtom)
  const saving = useAtomValue(anyNoteSavingAtom)
  const select = useAtomSet(selectedNoteAtom)
  const selected = note === "new" ? undefined : note
  const detail = useAtomValue(
    selected ? noteDetailAtom(selected) : noDetailAtom
  )
  useEffect(() => select(selected), [select, selected])

  const loadingPage = loadResult.waiting
  // Any notes network activity: list, paging and detail reads, and note changes. One busy interval
  // for all of them, so moving between reads and writes neither restarts nor flashes the badge.
  const busy =
    window.waiting ||
    loadingPage ||
    saving ||
    (selected !== undefined &&
      (detail.waiting || AsyncResult.isInitial(detail)))
  const loading = useDelayed(busy)
  const refresh = () => {
    loadPage(Atom.Reset)
    refreshWindow()
  }
  const canLoad = AsyncResult.isSuccess(window)
    ? {
        next: noteEdgeCursor(window.value, "next") !== null,
        previous: noteEdgeCursor(window.value, "previous") !== null,
      }
    : { next: false, previous: false }
  const loadFailed =
    AsyncResult.isFailure(loadResult) &&
    !Cause.hasInterruptsOnly(loadResult.cause)

  return (
    <main className="mx-auto flex h-dvh max-w-6xl flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Notes</h1>
        <div className="flex items-center gap-2">
          <p
            role="status"
            className="flex h-8 w-28 items-center justify-center"
          >
            {loading && (
              // Pinned to the top center of the viewport, like Gmail; never takes clicks.
              <span className="pointer-events-none fixed top-0 left-1/2 z-50 flex h-8 -translate-x-1/2 items-center gap-2 bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-md">
                <Spinner className="inline size-3" aria-hidden="true" />
                Loading…
              </span>
            )}
          </p>
          <Button variant="ghost" nativeButton={false} render={<Link to="/" />}>
            Back to app
          </Button>
        </div>
      </header>

      {/* One bordered surface, as in the job list: list column with its toolbar, then the editor. */}
      <div className="flex min-h-0 flex-1 shadow-[0_0_0_1px_var(--border)]">
        <section
          aria-label="Note list"
          className="flex min-h-0 w-[27rem] shrink-0 flex-col border-r"
        >
          <div className="flex min-h-12 shrink-0 items-center gap-2 border-b px-3">
            <div className="min-w-0 flex-1 overflow-x-auto">
              <NoteTagFilter value={filter} onChange={setFilter} />
            </div>
            <Button
              size="icon-sm"
              className="shrink-0"
              aria-label="New note"
              title="New note"
              nativeButton={false}
              render={<Link to="/notes" search={{ note: "new" }} />}
            >
              <Plus aria-hidden="true" />
            </Button>
          </div>

          {loadFailed && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3 py-2 text-sm text-destructive"
            >
              More notes could not be loaded.
              <Button variant="outline" size="xs" onClick={retryLoad}>
                Retry
              </Button>
            </div>
          )}

          {AsyncResult.isFailure(window) ? (
            <div role="alert" className="space-y-2 p-3">
              <p>{readFailureMessage(window.cause)}</p>
              <Button onClick={refresh} disabled={window.waiting}>
                Retry loading
              </Button>
            </div>
          ) : AsyncResult.isSuccess(visible) ? (
            visible.value.length === 0 && !canLoad.next && !canLoad.previous ? (
              <Empty className="m-auto p-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <NotebookPen aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>No notes</EmptyTitle>
                  <EmptyDescription>
                    {filter === "all"
                      ? "Create your first note."
                      : `No notes tagged ${filter}.`}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <NoteList
                  key={filter}
                  ids={visible.value}
                  selected={selected}
                  onSelect={(id: NoteId) =>
                    void navigate({ search: { note: id } })
                  }
                  canLoad={canLoad}
                  paused={loadingPage || loadFailed}
                  onLoad={loadPage}
                />
              </div>
            )
          ) : null}
        </section>

        <section
          aria-label="Note editor"
          className="flex min-h-0 min-w-0 flex-1 flex-col p-6"
        >
          {note ? (
            <NoteEditor note={note} />
          ) : (
            <p className="m-auto text-muted-foreground">
              Select a note or create one.
            </p>
          )}
        </section>
      </div>
    </main>
  )
}
