import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  FolderInput,
  Mail,
  MailOpen,
  RotateCcw,
  Star,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu"
import { stageLabels, stages } from "../../model/display"
import type { JobListItem } from "../../model/types"
import type { JobActions } from "../../state/use-job-actions"
import { DeleteForeverDialog } from "./delete-forever-dialog"
import { IconAction } from "./icon-action"
import { LabelMenu } from "./label-menu"

/** The same four job controls target either the open job or the visible checked jobs. */
export function JobActionButtons(
  props: {
    actions: Omit<JobActions, "pending">
    disabled: boolean
    inTrash: boolean
  } & (
    | { kind: "open-job"; item: JobListItem; onMarkUnseen: () => void }
    | { kind: "checked-jobs"; items: ReadonlyArray<JobListItem> }
  )
): React.JSX.Element {
  const { actions, disabled } = props
  const single = props.kind === "open-job"
  const items = props.kind === "open-job" ? [props.item] : props.items
  const ids = items.map((item) => item.id)
  const firstStage = items.at(0)?.stage ?? null
  const commonStage = items.every((item) => item.stage === firstStage)
    ? firstStage
    : undefined
  const allStarred = items.every((item) => item.starred)
  const allArchived = items.every((item) => item.archived)
  const allTrashed = items.every((item) => item.trashed)
  const allSeen = items.every((item) => item.seen)
  const blocked = disabled || items.length === 0
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  return (
    <div
      role="group"
      aria-label={single ? "Open job actions" : "Checked job actions"}
      className="flex items-center gap-0.5"
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            single ? (
              <Button
                variant="outline"
                size="xs"
                disabled={blocked}
                aria-label="Move to"
              >
                {commonStage ? stageLabels[commonStage] : "Inbox"}
                <ChevronDown aria-hidden="true" />
              </Button>
            ) : (
              <IconAction label="Move to" disabled={blocked}>
                <FolderInput />
              </IconAction>
            )
          }
        />
        <DropdownMenuContent align="start" className="w-52">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Move to</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={commonStage === undefined ? "" : (commonStage ?? "inbox")}
              onValueChange={(value) => {
                if (blocked) return
                const stage = stages.find((candidate) => candidate === value)
                if (stage) actions.setStage(ids, stage)
                else if (value === "inbox") actions.setStage(ids, null)
              }}
            >
              <DropdownMenuRadioItem value="inbox">Inbox</DropdownMenuRadioItem>
              <DropdownMenuSeparator />
              {stages.map((stage) => (
                <DropdownMenuRadioItem key={stage} value={stage}>
                  {stageLabels[stage]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <LabelMenu items={items} disabled={blocked} setLabel={actions.setLabel} />
      <IconAction
        label={allStarred ? "Unstar" : "Star"}
        disabled={blocked}
        onClick={() => actions.setStarred(ids, !allStarred)}
      >
        <Star className={cn(allStarred && "fill-amber-400 text-amber-500")} />
      </IconAction>
      <IconAction
        label={single || allSeen ? "Mark as unread" : "Mark as read"}
        disabled={blocked}
        onClick={() => {
          if (props.kind === "open-job") props.onMarkUnseen()
          else actions.setSeen(ids, !allSeen)
        }}
      >
        {single || allSeen ? <Mail /> : <MailOpen />}
      </IconAction>
      <IconAction
        label={allArchived ? "Unarchive" : "Archive"}
        disabled={blocked}
        onClick={() => actions.setArchived(ids, !allArchived)}
      >
        {allArchived ? <ArchiveRestore /> : <Archive />}
      </IconAction>
      <IconAction
        label={allTrashed ? "Restore" : "Move to trash"}
        disabled={blocked}
        onClick={() => actions.setTrashed(ids, !allTrashed)}
      >
        {allTrashed ? <RotateCcw /> : <Trash2 />}
      </IconAction>
      {props.inTrash && items.length > 0 && allTrashed && (
        <>
          <IconAction
            label="Delete forever"
            className="text-destructive"
            disabled={blocked}
            onClick={() => setConfirmingDelete(true)}
          >
            <Trash2 />
          </IconAction>
          <DeleteForeverDialog
            open={confirmingDelete}
            onOpenChange={setConfirmingDelete}
            title={
              items.length === 1
                ? "Delete this job forever?"
                : `Delete ${items.length} jobs forever?`
            }
            onConfirm={() => actions.deleteForever(ids)}
          />
        </>
      )}
    </div>
  )
}
