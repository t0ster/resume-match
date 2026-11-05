import { useAtomValue } from "@effect/atom-react"
import * as DateTime from "effect/DateTime"
import { cn } from "cn"
import type { NoteId } from "@repo/backend/notes/schema"
import { Badge } from "#components/ui/badge"
import { noteFailureAtom, noteSummaryAtom } from "#pages/notes/atoms.ts"

/** Fixed row height; the virtualizer and scroll anchoring rely on it. */
export const NOTE_ROW_HEIGHT = 84

/** A note's creation date, as the list and editor show it. */
export function NoteCreated({ at }: { at: DateTime.Utc }) {
  return (
    <time
      dateTime={DateTime.formatIso(at)}
      className="shrink-0 text-xs text-muted-foreground"
    >
      {DateTime.formatUtc(at, { locale: "en", dateStyle: "medium" })}
    </time>
  )
}

/** One summary row: title, snippet, tag badges, created date; a link-like button with aria-current when selected. */
export function NoteRow({
  id,
  selected,
  onSelect,
}: {
  id: NoteId
  selected: boolean
  onSelect: () => void
}) {
  const summary = useAtomValue(noteSummaryAtom(id))
  const failure = useAtomValue(noteFailureAtom(id))
  // A failed creation has no summary; its row shows the unsaved title.
  const title =
    summary?.title ??
    (failure?.change._tag === "Create" ? failure.change.title : "")

  return (
    <button
      type="button"
      aria-current={selected ? "page" : undefined}
      onClick={onSelect}
      className={cn(
        "flex h-full w-full flex-col gap-1 border-b px-3 py-2 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        selected && "bg-muted",
        failure && "bg-destructive/5"
      )}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate font-medium">{title}</span>
        {summary && <NoteCreated at={summary.createdAt} />}
      </span>
      <span className="truncate text-sm text-muted-foreground">
        {failure ? (
          <span className="text-destructive">{failure.message}</span>
        ) : (
          summary?.snippet || " "
        )}
      </span>
      <span className="flex h-5 gap-1 overflow-hidden">
        {summary?.tags.map((tag) => (
          <Badge key={tag} variant="secondary" className="capitalize">
            {tag}
          </Badge>
        ))}
      </span>
    </button>
  )
}
