import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react"
import { useState } from "react"
import { Button } from "#components/ui/button"
import { Checkbox } from "#components/ui/checkbox"
import { cn } from "cn"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import type { SortOrder } from "../../state/use-job-list-view"
import type { JobActions } from "../../state/use-job-actions"
import type { JobListItem } from "../../model/types"
import type { JobFilters } from "../../model/job-filters"
import { DeleteForeverDialog } from "../shared/delete-forever-dialog"
import { JobActionButtons } from "../shared/job-action-buttons"
import { JobFilterButton } from "./job-filters"

/** The dropdown picks a sort family by its default order; the arrow button reverses it. */
const sortItems: Array<{ value: SortOrder; label: string }> = [
  { value: "newest", label: "Newest" },
  { value: "best-match", label: "Best match" },
]

const reverseSort: Record<SortOrder, SortOrder> = {
  newest: "oldest",
  oldest: "newest",
  "best-match": "worst-match",
  "worst-match": "best-match",
}

const sortOrderLabels: Record<SortOrder, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  "best-match": "Best match first",
  "worst-match": "Worst match first",
}

/**
 * List header: check-all, the folder title, the job or checked count, filters and sort order; in
 * the Trash folder, also Empty trash.
 */
export function JobListToolbar({
  title,
  total,
  loaded,
  onRefresh,
  checkedItems,
  actions,
  writing,
  onCheckAll,
  sort,
  onSortChange,
  filters,
  trashCount,
}: {
  title: string
  /** Jobs in the folder, scope, search and filters, loaded or not. */
  total: number
  /** Loaded rows; check-all checks these. */
  loaded: number
  /** Set while polling is paused: reads page one again. */
  onRefresh: (() => void) | undefined
  checkedItems: ReadonlyArray<JobListItem>
  actions: Omit<JobActions, "pending">
  writing: boolean
  onCheckAll: (checked: boolean) => void
  sort: SortOrder
  onSortChange: (sort: SortOrder) => void
  /** Absent: no Filter button. */
  filters?: { value: JobFilters; onChange: (filters: JobFilters) => void }
  /** Jobs in the whole trash; set only in the Trash folder. */
  trashCount?: number
}) {
  const checkedCount = checkedItems.length
  const anyChecked = checkedCount > 0
  const allChecked = loaded > 0 && checkedCount === loaded
  const someChecked = anyChecked && !allChecked
  const [confirmingEmpty, setConfirmingEmpty] = useState(false)
  const reversed = sort === "oldest" || sort === "worst-match"
  const family = reversed ? reverseSort[sort] : sort

  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
      <span className="flex size-9 items-center justify-center">
        <Checkbox
          aria-label={allChecked ? "Uncheck all jobs" : "Check all jobs"}
          checked={allChecked}
          indeterminate={someChecked}
          disabled={loaded === 0}
          // Like Gmail, a partly checked list unchecks.
          onCheckedChange={(on) => onCheckAll(on && !someChecked)}
        />
      </span>
      {/* Over the limit the actions are disabled anyway; hiding them leaves room for the notice. */}
      {anyChecked && checkedCount <= 500 && (
        <JobActionButtons
          kind="checked-jobs"
          items={checkedItems}
          inTrash={trashCount !== undefined}
          actions={actions}
          disabled={writing}
        />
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
        {onRefresh && !anyChecked && (
          <Button
            variant="outline"
            size="xs"
            disabled={writing}
            onClick={onRefresh}
          >
            Refresh
          </Button>
        )}
        {trashCount !== undefined && (
          <>
            {!anyChecked && (
              <Button
                variant="outline"
                size="xs"
                disabled={writing || trashCount === 0}
                onClick={() => setConfirmingEmpty(true)}
              >
                Empty trash
              </Button>
            )}
            <DeleteForeverDialog
              open={confirmingEmpty}
              onOpenChange={setConfirmingEmpty}
              title={
                trashCount === 1
                  ? "Delete the job in the trash forever?"
                  : `Delete all ${trashCount} jobs in the trash forever?`
              }
              onConfirm={actions.emptyTrash}
            />
          </>
        )}
        {/* Selection swaps the toolbar contents in place; the fixed height never wraps. */}
        <span
          role="status"
          aria-live="polite"
          className={cn(
            "text-xs whitespace-nowrap text-muted-foreground tabular-nums",
            checkedCount <= 500 && "hidden sm:inline"
          )}
        >
          {checkedCount > 500
            ? "Select at most 500 jobs"
            : anyChecked
              ? `${checkedCount} checked`
              : `${total} ${total === 1 ? "job" : "jobs"}`}
        </span>
        {!anyChecked && (
          <>
            {filters && (
              <JobFilterButton
                filters={filters.value}
                onChange={filters.onChange}
              />
            )}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-8"
                    aria-label={`${sortOrderLabels[sort]}, reverse order`}
                    onClick={() => onSortChange(reverseSort[sort])}
                  />
                }
              >
                {reversed ? (
                  <ArrowUpNarrowWide aria-hidden="true" />
                ) : (
                  <ArrowDownWideNarrow aria-hidden="true" />
                )}
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {sortOrderLabels[sort]}, reverse order
              </TooltipContent>
            </Tooltip>
            <Select
              items={sortItems}
              value={family}
              onValueChange={(value) => value && onSortChange(value)}
            >
              <SelectTrigger
                size="sm"
                aria-label="Sort jobs"
                className="h-8 border-b-transparent text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end" alignItemWithTrigger={false}>
                <SelectGroup>
                  {sortItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </>
        )}
      </div>
    </div>
  )
}
