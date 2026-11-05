import { noteTagSchema } from "@repo/backend/notes/schema"
import type { NoteFilter } from "@repo/backend/notes/schema"
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group"

const filters: ReadonlyArray<NoteFilter> = ["all", ...noteTagSchema.literals]

/** Single-select toggle group: "All" plus each catalog tag; the list's filter. Same primitive as NoteTagToggles. */
export function NoteTagFilter({
  value,
  onChange,
}: {
  value: NoteFilter
  onChange: (filter: NoteFilter) => void
}) {
  return (
    <ToggleGroup
      aria-label="Filter notes by tag"
      variant="outline"
      size="sm"
      spacing={1}
      value={[value]}
      onValueChange={([next]) => {
        const filter = filters.find((f) => f === next)
        // Pressing the active item empties the group; keep it selected.
        if (filter) onChange(filter)
      }}
      className="flex-nowrap"
    >
      {filters.map((filter) => (
        <ToggleGroupItem key={filter} value={filter} className="px-2.5">
          {filter}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
