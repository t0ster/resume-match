import type { ReactElement } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu"
import { stageLabels } from "../../model/display"
import { stages } from "../../model/types"
import type { Stage } from "../../model/types"

/** Value of the stage menu's "Inbox" entry: no stage. */
const inboxValue = "inbox"

const stageShortcuts: Partial<Record<Stage, string>> = {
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
