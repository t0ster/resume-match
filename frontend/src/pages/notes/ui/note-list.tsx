import { useVirtualizer } from "@tanstack/react-virtual"
import { useEffect, useLayoutEffect, useRef } from "react"
import type { NoteId } from "@repo/backend/notes/schema"
import { NOTE_ROW_HEIGHT, NoteRow } from "#pages/notes/ui/note-row"
import type { NoteLoadDirection } from "#pages/notes/lib/note-feed.ts"

/** Rows from an edge at which the next page loads. */
const LOAD_THRESHOLD = 10

/**
 * Virtualized list of note rows (fixed height), loading near both edges, anchored by note ID;
 * marks the selected row. The top visible row is the scroll anchor: when rows are prepended or
 * evicted above it, the scroll offset follows it by ID. Nearing an edge with more rows beyond it
 * loads the next page there, unless paused.
 */
export function NoteList({
  ids,
  selected,
  onSelect,
  canLoad,
  paused,
  onLoad,
}: {
  ids: ReadonlyArray<NoteId>
  selected: NoteId | undefined
  onSelect: (id: NoteId) => void
  canLoad: Record<NoteLoadDirection, boolean>
  /** Suppresses automatic loading while a page load is in flight or after a failed load. */
  paused: boolean
  onLoad: (direction: NoteLoadDirection) => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: ids.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => NOTE_ROW_HEIGHT,
    getItemKey: (index) => ids[index],
    overscan: 8,
    // Server rendering has no viewport: render the first screen of rows into the HTML.
    initialRect: { width: 0, height: 12 * NOTE_ROW_HEIGHT },
  })

  // Anchor: the top visible row and how far it is scrolled past. At the top of the whole list
  // there is none, so new rows on top stay in view.
  const anchor = useRef<{ id: NoteId; offset: number } | null>(null)
  const saveAnchor = () => {
    const scrollTop = scrollRef.current?.scrollTop ?? 0
    const index = Math.floor(scrollTop / NOTE_ROW_HEIGHT)
    const id = ids[index] as NoteId | undefined
    anchor.current =
      id && (scrollTop > 0 || canLoad.previous)
        ? { id, offset: scrollTop - index * NOTE_ROW_HEIGHT }
        : null
  }

  useLayoutEffect(() => {
    const element = scrollRef.current
    const current = anchor.current
    if (!element || !current) {
      saveAnchor()
      return
    }
    const index = ids.indexOf(current.id)
    if (index >= 0) {
      const scrollTop = index * NOTE_ROW_HEIGHT + current.offset
      if (element.scrollTop !== scrollTop) element.scrollTop = scrollTop
    }
    saveAnchor()
    // Only a change of rows moves the anchor.
  }, [ids])

  const items = virtualizer.getVirtualItems()
  const firstIndex = items.at(0)?.index
  const lastIndex = items.at(-1)?.index
  useEffect(() => {
    const element = scrollRef.current
    if (paused || !element) return
    // The live offset, not the render's: anchoring may have just moved it.
    const top = Math.floor(element.scrollTop / NOTE_ROW_HEIGHT)
    const bottom = Math.ceil(
      (element.scrollTop + element.clientHeight) / NOTE_ROW_HEIGHT
    )
    if (canLoad.next && bottom >= ids.length - LOAD_THRESHOLD) onLoad("next")
    else if (canLoad.previous && top <= LOAD_THRESHOLD) onLoad("previous")
  }, [
    firstIndex,
    lastIndex,
    ids.length,
    canLoad.next,
    canLoad.previous,
    paused,
    onLoad,
  ])

  return (
    <div
      ref={scrollRef}
      onScroll={saveAnchor}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
    >
      <ul
        aria-label="Notes"
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {items.map((item) => {
          const id = ids[item.index]
          return (
            <li
              key={item.key}
              data-note-id={id}
              aria-setsize={ids.length}
              aria-posinset={item.index + 1}
              className="absolute inset-x-0"
              style={{ top: item.start, height: NOTE_ROW_HEIGHT }}
            >
              <NoteRow
                id={id}
                selected={id === selected}
                onSelect={() => onSelect(id)}
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}
