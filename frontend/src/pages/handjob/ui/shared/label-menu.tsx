import type { ReactElement } from "react"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu"
import type { Label } from "../../model/types"
import { LabelDot } from "./label-chip"

/** Adds or removes labels; a label is checked when every target job has it. */
export function LabelMenu({
  trigger,
  labels,
  appliedLabelIds,
  onToggle,
}: {
  trigger: ReactElement
  labels: Array<Label>
  /** Label IDs every target job has. */
  appliedLabelIds: ReadonlySet<string>
  onToggle: (labelId: string, on: boolean) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Label as</DropdownMenuLabel>
          {labels.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              No labels yet. Create one in the sidebar.
            </p>
          )}
          {labels.map((label) => (
            <DropdownMenuCheckboxItem
              key={label.id}
              checked={appliedLabelIds.has(label.id)}
              onCheckedChange={(on) => onToggle(label.id, on)}
              closeOnClick={false}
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
