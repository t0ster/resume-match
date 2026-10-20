import { useEffect, useRef } from "react"
import { SearchX } from "lucide-react"
import { cn } from "cn"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import type { Label } from "../../model/types"
import type { FitActions } from "../../state/use-triage-actions"
import type { TriageRow } from "../../state/use-triage-store"
import type { SortOrder } from "../../state/use-triage-view"
import { JobListToolbar } from "./job-list-toolbar"
import { JobRow } from "./job-row"

/** Toolbar and rows of the jobs in the current folder. */
export function JobList({
  title,
  rows,
  labels,
  openJobId,
  onOpen,
  checked,
  onCheckedChange,
  sort,
  onSortChange,
  onToggleStar,
  bulk,
  emptyMessage,
  showStage,
  className,
}: {
  title: string
  rows: Array<TriageRow>
  labels: Array<Label>
  openJobId: string | undefined
  onOpen: (jobId: string) => void
  checked: ReadonlySet<string>
  onCheckedChange: (checked: Set<string>) => void
  sort: SortOrder
  onSortChange: (sort: SortOrder) => void
  onToggleStar: (jobId: string) => void
  bulk: FitActions
  emptyMessage: { title: string; description: string }
  /** Show each job's stage; off in folders that imply it. */
  showStage: boolean
  className?: string
}) {
  const now = new Date()
  const labelById = new Map(labels.map((label) => [label.id, label]))

  // Keep the open job visible when moving with the keyboard.
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (!openJobId) return
    listRef.current
      ?.querySelector(`[data-job-id="${CSS.escape(openJobId)}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [openJobId])

  const setChecked = (jobId: string, on: boolean) => {
    const next = new Set(checked)
    if (on) next.add(jobId)
    else next.delete(jobId)
    onCheckedChange(next)
  }

  return (
    <section
      aria-label={`${title} jobs`}
      className={cn("flex min-h-0 flex-col", className)}
    >
      <JobListToolbar
        title={title}
        rows={rows}
        checkedRows={rows.filter((row) => checked.has(row.job.id))}
        labels={labels}
        onCheckAll={(on) =>
          onCheckedChange(
            on ? new Set(rows.map((row) => row.job.id)) : new Set()
          )
        }
        sort={sort}
        onSortChange={onSortChange}
        bulk={bulk}
      />
      {rows.length === 0 ? (
        <Empty className="m-auto p-8">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchX aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{emptyMessage.title}</EmptyTitle>
            <EmptyDescription>{emptyMessage.description}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul
          ref={listRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {rows.map((row) => (
            <JobRow
              key={row.job.id}
              row={row}
              labels={row.fit.labelIds.flatMap((id) => labelById.get(id) ?? [])}
              now={now}
              open={row.job.id === openJobId}
              checked={checked.has(row.job.id)}
              showStage={showStage}
              onOpen={() => onOpen(row.job.id)}
              onCheckedChange={(on) => setChecked(row.job.id, on)}
              onToggleStar={() => onToggleStar(row.job.id)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
