import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  Ellipsis,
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
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu"
import { stageLabels, stages } from "../../model/display"
import type { appliedVersionChoices } from "../../model/resume-scope"
import type { JobListItem } from "../../model/types"
import type { JobActions } from "../../state/use-job-actions"
import { AppliedVersionItems } from "./applied-version-items"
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
    | {
        kind: "open-job"
        item: JobListItem
        onMarkUnseen: () => void
        /** Moving the open job to Applied first asks which of these versions it was applied with. */
        appliedWith: {
          choices: ReturnType<typeof appliedVersionChoices>
          shownVersionId: string | undefined
        }
      }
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
  // Shown as icon buttons, or as items of the open job's "More actions" menu when narrow.
  const secondary = [
    {
      label: single || allSeen ? "Mark as unread" : "Mark as read",
      icon: single || allSeen ? <Mail /> : <MailOpen />,
      onSelect: () => {
        if (props.kind === "open-job") props.onMarkUnseen()
        else actions.setSeen(ids, !allSeen)
      },
    },
    {
      label: allArchived ? "Unarchive" : "Archive",
      icon: allArchived ? <ArchiveRestore /> : <Archive />,
      onSelect: () => actions.setArchived(ids, !allArchived),
    },
    {
      label: allTrashed ? "Restore" : "Move to trash",
      icon: allTrashed ? <RotateCcw /> : <Trash2 />,
      onSelect: () => actions.setTrashed(ids, !allTrashed),
    },
    ...(props.inTrash && items.length > 0 && allTrashed
      ? [
          {
            label: "Delete forever",
            icon: <Trash2 />,
            onSelect: () => setConfirmingDelete(true),
            destructive: true,
          },
        ]
      : []),
  ]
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
              {stages.map((stage) =>
                stage === "applied" &&
                props.kind === "open-job" &&
                props.appliedWith.choices.length > 0 ? (
                  <DropdownMenuSub key={stage}>
                    <DropdownMenuSubTrigger disabled={blocked}>
                      <span className="flex-1">{stageLabels[stage]}</span>
                      {commonStage === stage && (
                        <Check aria-label="Current stage" />
                      )}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-60">
                      <DropdownMenuGroup>
                        <DropdownMenuLabel>Applied with</DropdownMenuLabel>
                      </DropdownMenuGroup>
                      <AppliedVersionItems
                        choices={props.appliedWith.choices}
                        shownVersionId={props.appliedWith.shownVersionId}
                        currentVersionId={props.item.appliedResumeVersionId}
                        onSelect={(versionId) =>
                          actions.setStage(ids, stage, versionId)
                        }
                      />
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => actions.setStage(ids, stage)}
                      >
                        {props.item.appliedResumeVersionId === null
                          ? "Without version"
                          : "Keep recorded version"}
                      </DropdownMenuItem>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                ) : (
                  <DropdownMenuRadioItem key={stage} value={stage}>
                    {stageLabels[stage]}
                  </DropdownMenuRadioItem>
                )
              )}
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
      {secondary.map(({ label, icon, onSelect, destructive }) => (
        <IconAction
          key={label}
          label={label}
          disabled={blocked}
          onClick={onSelect}
          className={cn(
            destructive && "text-destructive",
            // The open job's toolbar moves these into "More actions" when it is narrow.
            single && "hidden @[32rem]/job-toolbar:inline-flex"
          )}
        >
          {icon}
        </IconAction>
      ))}
      {single && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <IconAction
                label="More actions"
                className="@[32rem]/job-toolbar:hidden"
              >
                <Ellipsis />
              </IconAction>
            }
          />
          <DropdownMenuContent align="start" className="w-48">
            <DropdownMenuGroup>
              {secondary.map(({ label, icon, onSelect, destructive }) => (
                <DropdownMenuItem
                  key={label}
                  disabled={blocked}
                  variant={destructive ? "destructive" : "default"}
                  onClick={onSelect}
                >
                  {icon}
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {props.inTrash && items.length > 0 && allTrashed && (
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
      )}
    </div>
  )
}
