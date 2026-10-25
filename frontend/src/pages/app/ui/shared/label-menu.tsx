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
import type { JobActions } from "../../state/use-job-actions"
import { LabelDot } from "./label-chip"
import { IconAction } from "./icon-action"

/** Mixed membership adds to all targets; checked membership removes from all targets. */
export function LabelMenu({
  items,
  disabled,
  setLabel,
}: {
  items: ReadonlyArray<JobListItem>
  disabled: boolean
  setLabel: JobActions["setLabel"]
}) {
  const labels = useLabelCatalog()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconAction label="Labels" disabled={disabled || items.length === 0}>
            <Tag />
          </IconAction>
        }
      />
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Labels</DropdownMenuLabel>
          {labels.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              No labels available.
            </p>
          )}
          {labels.map((label) => (
            <DropdownMenuCheckboxItem
              key={label.id}
              checked={items.every((item) => item.labelIds.includes(label.id))}
              disabled={disabled}
              onCheckedChange={(present) => {
                if (!disabled)
                  void setLabel(
                    items.map((item) => item.id),
                    label.id,
                    present
                  )
              }}
              className="text-sm font-normal tracking-normal normal-case"
            >
              <LabelDot label={label} />
              {label.name}
              {items.some((item) => item.labelIds.includes(label.id)) &&
                !items.every((item) => item.labelIds.includes(label.id)) &&
                " (some)"}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
