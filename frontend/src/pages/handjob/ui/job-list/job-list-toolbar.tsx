import {
  ArrowDownUp,
  Eye,
  EyeOff,
  FolderInput,
  Mail,
  MailOpen,
  Star,
  Tag,
} from "lucide-react"
import { cn } from "cn"
import { Checkbox } from "#components/ui/checkbox"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import type { Label } from "../../model/types"
import type { SortOrder } from "../../state/use-triage-view"
import type { FitActions } from "../../state/use-triage-actions"
import type { TriageRow } from "../../state/use-triage-store"
import { IconAction } from "../shared/icon-action"
import { LabelMenu } from "../shared/label-menu"
import { StageMenu } from "../shared/stage-menu"

const sortItems: Array<{ value: SortOrder; label: string }> = [
  { value: "newest", label: "Newest" },
  { value: "best-fit", label: "Best fit" },
]

/**
 * List header: check-all, then either the folder title or bulk actions over the checked jobs,
 * the job count and sort order.
 */
export function JobListToolbar({
  title,
  rows,
  checkedRows,
  labels,
  onCheckAll,
  sort,
  onSortChange,
  bulk,
}: {
  title: string
  rows: Array<TriageRow>
  checkedRows: Array<TriageRow>
  labels: Array<Label>
  onCheckAll: (checked: boolean) => void
  sort: SortOrder
  onSortChange: (sort: SortOrder) => void
  bulk: FitActions
}) {
  const anyChecked = checkedRows.length > 0
  const allChecked = rows.length > 0 && checkedRows.length === rows.length
  const someChecked = anyChecked && !allChecked

  const firstStage = checkedRows.at(0)?.fit.stage ?? null
  const commonStage = checkedRows.every((row) => row.fit.stage === firstStage)
    ? firstStage
    : undefined
  const commonLabels = new Set(
    labels
      .filter((label) =>
        checkedRows.every((row) => row.fit.labelIds.includes(label.id))
      )
      .map((label) => label.id)
  )
  const allStarred = checkedRows.every((row) => row.fit.starredAt)
  const allHidden = checkedRows.every((row) => row.fit.hiddenAt)
  const allSeen = checkedRows.every((row) => row.fit.seenAt)

  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
      <span className="flex size-9 items-center justify-center">
        <Checkbox
          aria-label={allChecked ? "Uncheck all jobs" : "Check all jobs"}
          checked={allChecked}
          indeterminate={someChecked}
          disabled={rows.length === 0}
          // Like Gmail, a partly checked list unchecks.
          onCheckedChange={(on) => onCheckAll(on && !someChecked)}
        />
      </span>
      {anyChecked && (
        <div
          role="toolbar"
          aria-label="Checked jobs"
          className="flex items-center gap-0.5"
        >
          <StageMenu
            value={commonStage}
            onChange={bulk.setStage}
            trigger={
              <IconAction label="Move to">
                <FolderInput />
              </IconAction>
            }
          />
          <LabelMenu
            labels={labels}
            appliedLabelIds={commonLabels}
            onToggle={bulk.toggleLabel}
            trigger={
              <IconAction label="Label">
                <Tag />
              </IconAction>
            }
          />
          <IconAction
            label={allStarred ? "Unstar" : "Star"}
            onClick={() => bulk.setStarred(!allStarred)}
          >
            <Star
              className={cn(allStarred && "fill-amber-400 text-amber-500")}
            />
          </IconAction>
          <IconAction
            label={allHidden ? "Unhide" : "Hide"}
            onClick={() => bulk.setHidden(!allHidden)}
          >
            {allHidden ? <Eye /> : <EyeOff />}
          </IconAction>
          <IconAction
            label={allSeen ? "Mark as unread" : "Mark as read"}
            onClick={() => bulk.setSeen(!allSeen)}
          >
            {allSeen ? <Mail /> : <MailOpen />}
          </IconAction>
        </div>
      )}
      <h1
        className={cn(
          "ml-1 truncate text-sm font-semibold",
          anyChecked && "sr-only"
        )}
      >
        {title}
      </h1>
      <div className="ml-auto flex items-center gap-3">
        <span
          aria-live="polite"
          className="hidden text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:inline"
        >
          {anyChecked
            ? `${checkedRows.length} of ${rows.length} checked`
            : `${rows.length} ${rows.length === 1 ? "job" : "jobs"}`}
        </span>
        <Select
          items={sortItems}
          value={sort}
          onValueChange={(value) => value && onSortChange(value)}
        >
          <SelectTrigger
            size="sm"
            aria-label="Sort jobs"
            className="h-8 border-b-transparent text-xs"
          >
            <ArrowDownUp aria-hidden="true" className="text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end" alignItemWithTrigger={false}>
            {sortItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
