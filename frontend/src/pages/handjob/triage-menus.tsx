import type { ReactElement } from "react"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu"
import { LabelDot } from "./fit-parts"
import { stageLabels, stages } from "./model"
import type { Label, Stage } from "./model"

/** Value of the stage menu's "Inbox" entry: no stage. */
const inboxValue = "inbox"

const stageShortcuts: Partial<Record<Stage, string>> = {
  interested: "I",
  applied: "A",
}

/** Moves jobs to a pipeline stage, or back to the inbox. */
export function StageMenu({
  trigger,
  value,
  onChange,
}: {
  trigger: ReactElement
  /** Current stage; undefined when the selected jobs differ. */
  value: Stage | null | undefined
  onChange: (stage: Stage | null) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Move to</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={value === undefined ? "" : (value ?? inboxValue)}
            onValueChange={(next: string) =>
              onChange(next === inboxValue ? null : (next as Stage))
            }
          >
            <DropdownMenuRadioItem value={inboxValue}>
              Inbox
            </DropdownMenuRadioItem>
            <DropdownMenuSeparator />
            {stages.map((stage) => (
              <DropdownMenuRadioItem key={stage} value={stage}>
                {stageLabels[stage]}
                {stageShortcuts[stage] && (
                  <DropdownMenuShortcut className="mr-5">
                    {stageShortcuts[stage]}
                  </DropdownMenuShortcut>
                )}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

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
