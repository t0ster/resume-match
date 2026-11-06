import { useEffect, useRef } from "react"
import type { ReactNode } from "react"
import { SearchX } from "lucide-react"
import { cn } from "cn"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import type { JobListEntry, Label } from "../../model/types"
import type { TriageActions, SortOrder } from "../../model/triage-controls"
import { JobListToolbar } from "./job-list-toolbar"
import { JobRow } from "./job-row"

/** Toolbar and entries of the jobs in the current folder. */
export function JobList({
  title,
  entries,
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
  renderMatchSummary,
}: {
  title: string
  entries: Array<JobListEntry>
  labels: Array<Label>
  openJobId: string | undefined
  onOpen: (jobId: string) => void
  checked: ReadonlySet<string>
  onCheckedChange: (checked: Set<string>) => void
  sort: SortOrder
  onSortChange: (sort: SortOrder) => void
  onToggleStar: (jobId: string) => void
  bulk: TriageActions
  emptyMessage: { title: string; description: string }
  /** Show each job's stage; off in folders that imply it. */
  showStage: boolean
  className?: string
  /** Optional per-entry rendering for a version-aware list summary. */
  renderMatchSummary?: (entry: JobListEntry) => ReactNode
}) {
  const now = new Date()
  const labelById = new Map(labels.map((label) => [label.id, label]))

  // Keep the open job visible when stepping with previous/next.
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
        entries={entries}
        checkedEntries={entries.filter((entry) => checked.has(entry.job.id))}
        labels={labels}
        onCheckAll={(on) =>
          onCheckedChange(
            on ? new Set(entries.map((entry) => entry.job.id)) : new Set()
          )
        }
        sort={sort}
        onSortChange={onSortChange}
        bulk={bulk}
      />
      {entries.length === 0 ? (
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
          {entries.map((entry) => (
            <JobRow
              key={entry.job.id}
              entry={entry}
              labels={entry.triage.labelIds.flatMap(
                (id) => labelById.get(id) ?? []
              )}
              now={now}
              open={entry.job.id === openJobId}
              checked={checked.has(entry.job.id)}
              showStage={showStage}
              onOpen={() => onOpen(entry.job.id)}
              onCheckedChange={(on) => setChecked(entry.job.id, on)}
              onToggleStar={() => onToggleStar(entry.job.id)}
              matchSummary={renderMatchSummary?.(entry)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
