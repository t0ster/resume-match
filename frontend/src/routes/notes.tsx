import { createFileRoute } from "@tanstack/react-router"
import { createIsomorphicFn } from "@tanstack/react-start"
import * as Schema from "effect/Schema"
import { noteIdSchema } from "@repo/backend/notes/schema"
import type { NoteId } from "@repo/backend/notes/schema"
import { awaitAtomSettled } from "#vendor/effect-atom-tanstack-react-router/router-atom-integration"
import {
  noteDetailAtom,
  noteFirstPageAtom,
  selectedNoteAtom,
} from "#pages/notes/atoms.ts"
import { NotesPage } from "#pages/notes/page"

const isNoteId = Schema.is(noteIdSchema)

/** `?note=<NoteId>` selects a note, `?note=new` opens an empty editor; anything else is dropped. */
function validateSearch(search: Record<string, unknown>): {
  note?: NoteId | "new"
} {
  const { note } = search
  return note === "new" || isNoteId(note) ? { note } : {}
}

/** Server rendering waits for a read; the browser only starts it. */
const awaitOnServer = createIsomorphicFn()
  .server(<TRead,>(read: Promise<TRead> | undefined) => read)
  .client(() => undefined)

export const Route = createFileRoute("/notes")({
  validateSearch,
  loaderDeps: ({ search }) => ({ note: search.note }),
  // The first list page and the selected note are in the server-rendered HTML and hydrate
  // without a second request. In the browser, selecting a note never waits: the read starts here
  // and the editor shows what the list knows meanwhile.
  loader: async ({ context: { registry }, deps }) => {
    // Selected before reading, so the cache retains the read note even before the page renders
    // (server rendering never runs the page's effect).
    registry.set(selectedNoteAtom, deps.note === "new" ? undefined : deps.note)
    const detail =
      deps.note && deps.note !== "new"
        ? awaitAtomSettled(registry, noteDetailAtom(deps.note))
        : undefined
    await Promise.all([
      awaitAtomSettled(registry, noteFirstPageAtom),
      awaitOnServer(detail),
    ])
  },
  // The page shows one user's notes.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  head: () => ({ meta: [{ title: "Notes" }] }),
  component: NotesPage,
})
