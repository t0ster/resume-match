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
import type { ResumeScope } from "../../model/resume-scope"
import type { JobListItem, ResumePickerItem } from "../../model/types"
import type { SortOrder } from "../../state/use-job-list-view"
import type { JobActions } from "../../state/use-job-actions"
import { useNow } from "../../state/use-now"
import { JobListToolbar } from "./job-list-toolbar"
import { JobRow } from "./job-row"

/** Toolbar and rows of the jobs in the current folder. */
export function JobList({
  title,
  items,
  scope,
  resumes,
  openJobId,
  onOpen,
  actions,
  writing,
  onToggleStar,
  checked,
  onCheckedChange,
  sort,
  onSortChange,
  emptyMessage,
  showStage,
  trashCount,
  className,
}: {
  title: string
  items: ReadonlyArray<JobListItem>
  scope: ResumeScope
  resumes: ReadonlyArray<ResumePickerItem>
  openJobId: string | undefined
  /** Opens a job, inspecting this resume's match, or the best in-scope one when undefined. */
  onOpen: (jobId: string, resumeId?: string) => void
  actions: Omit<JobActions, "pending">
  writing: boolean
  onToggleStar: (item: JobListItem) => void
  checked: ReadonlySet<string>
  onCheckedChange: (checked: Set<string>) => void
  sort: SortOrder
  onSortChange: (sort: SortOrder) => void
  emptyMessage: { title: string; description: string }
  /** Show each job's stage; off in folders that imply it. */
  showStage: boolean
  /** Jobs in the whole trash; set only in the Trash folder. */
  trashCount?: number
  className?: string
}) {
  const now = useNow()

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
        total={items.length}
        checkedItems={items.filter((item) => checked.has(item.id))}
        actions={actions}
        writing={writing}
        onCheckAll={(on) =>
          onCheckedChange(
            on ? new Set(items.map((item) => item.id)) : new Set()
          )
        }
        sort={sort}
        onSortChange={onSortChange}
        trashCount={trashCount}
      />
      {items.length === 0 ? (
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
          {items.map((item) => (
            <JobRow
              key={item.id}
              item={item}
              scope={scope}
              resumes={resumes}
              onInspect={(resumeId) => onOpen(item.id, resumeId)}
              now={now}
              open={item.id === openJobId}
              checked={checked.has(item.id)}
              showStage={showStage}
              onOpen={() => onOpen(item.id)}
              writing={writing}
              onToggleStar={() => onToggleStar(item)}
              onCheckedChange={(on) => setChecked(item.id, on)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
