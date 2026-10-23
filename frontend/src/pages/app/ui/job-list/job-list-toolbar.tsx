import { ArrowDownUp } from "lucide-react"
import { Checkbox } from "#components/ui/checkbox"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import type { SortOrder } from "../../state/use-job-list-view"

const sortItems: Array<{ value: SortOrder; label: string }> = [
  { value: "newest", label: "Newest" },
  { value: "best-match", label: "Best match" },
]

/** List header: check-all, the folder title, the job or checked count and sort order. */
export function JobListToolbar({
  title,
  total,
  checkedCount,
  onCheckAll,
  sort,
  onSortChange,
}: {
  title: string
  total: number
  checkedCount: number
  onCheckAll: (checked: boolean) => void
  sort: SortOrder
  onSortChange: (sort: SortOrder) => void
}) {
  const anyChecked = checkedCount > 0
  const allChecked = total > 0 && checkedCount === total
  const someChecked = anyChecked && !allChecked

  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
      <span className="flex size-9 items-center justify-center">
        <Checkbox
          aria-label={allChecked ? "Uncheck all jobs" : "Check all jobs"}
          checked={allChecked}
          indeterminate={someChecked}
          disabled={total === 0}
          // Like Gmail, a partly checked list unchecks.
          onCheckedChange={(on) => onCheckAll(on && !someChecked)}
        />
      </span>
      <h1 className="ml-1 truncate text-sm font-semibold">{title}</h1>
      <div className="ml-auto flex items-center gap-3">
        <span
          aria-live="polite"
          className="hidden text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:inline"
        >
          {anyChecked
            ? `${checkedCount} of ${total} checked`
            : `${total} ${total === 1 ? "job" : "jobs"}`}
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
