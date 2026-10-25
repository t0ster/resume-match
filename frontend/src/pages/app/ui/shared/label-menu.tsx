import { Tag } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu"
import { useLabelCatalog } from "../../state/label-catalog"
import type { JobListItem } from "../../model/types"
import { LabelDot } from "./label-chip"
import { IconAction } from "./icon-action"

/** Read-only membership menu; ticket 05 connects single and bulk membership writes. */
export function LabelMenu({ items }: { items: ReadonlyArray<JobListItem> }) {
  const labels = useLabelCatalog()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconAction label="Labels" disabled={items.length === 0}>
            <Tag />
          </IconAction>
        }
      />
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Labels</DropdownMenuLabel>
          <p className="px-3 py-2 text-xs text-muted-foreground">
            Label assignment is not available yet.
          </p>
          {labels.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              No labels available.
            </p>
          )}
          {labels.map((label) => (
            <DropdownMenuCheckboxItem
              key={label.id}
              checked={items.every((item) => item.labelIds.includes(label.id))}
              disabled
              className="text-sm font-normal tracking-normal normal-case"
            >
              <LabelDot label={label} />
              {label.name}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
