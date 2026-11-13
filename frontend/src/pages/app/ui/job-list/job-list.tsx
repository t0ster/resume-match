import { useEffect, useRef } from "react"
import { SearchX } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import type { ResumeScope } from "../../model/resume-scope"
import type { JobListItem, ResumePickerItem } from "../../model/types"
import type { JobFilters } from "../../model/job-filters"
import type { SortOrder } from "../../state/use-job-list-view"
import type { JobActions } from "../../state/use-job-actions"
import type { ReadFailure } from "../../state/use-job-list"
import { useNow } from "../../state/use-now"
import { ActiveFilterChips } from "./job-filters"
import { JobListToolbar } from "./job-list-toolbar"
import { JobRow } from "./job-row"

/** Toolbar, active filters and rows of the jobs in the current folder. */
export function JobList({
  title,
  items,
  total,
  hasNextPage,
  loadingMore,
  loadMoreFailure,
  onLoadMore,
  onRefresh,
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
  filters,
  emptyMessage,
  showStage,
  trashCount,
  className,
}: {
  title: string
  /** Loaded rows of the folder. */
  items: ReadonlyArray<JobListItem>
  /** Jobs in the folder, scope, search and filters, loaded or not. */
  total: number
  hasNextPage: boolean
  loadingMore: boolean
  loadMoreFailure: ReadFailure | undefined
  onLoadMore: () => void
  /** Set while polling is paused: reads page one again. */
  onRefresh: (() => void) | undefined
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
  /** Absent: no filter controls. */
  filters?: { value: JobFilters; onChange: (filters: JobFilters) => void }
  emptyMessage: { title: string; description: string }
  /** Show each job's stage; off in folders that imply it. */
  showStage: boolean
  /** Jobs in the whole trash; set only in the Trash folder. */
  trashCount?: number
  className?: string
}) {
  const now = useNow()

  // Keep the open job visible when stepping with previous/next.
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (!openJobId) return
    listRef.current
      ?.querySelector(`[data-job-id="${CSS.escape(openJobId)}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [openJobId])

  // Reads the next page as the end of the list scrolls into view.
  const sentinelRef = useRef<HTMLLIElement>(null)
  const loadMore = useRef(onLoadMore)
  loadMore.current = onLoadMore
  const canLoad = hasNextPage && !loadingMore && !loadMoreFailure && !writing
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || !canLoad) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore.current()
      },
      { rootMargin: "200px" }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [canLoad, items.length])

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
        total={total}
        loaded={items.length}
        onRefresh={onRefresh}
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
        filters={filters}
        trashCount={trashCount}
      />
      {filters && (
        <ActiveFilterChips
          filters={filters.value}
          onChange={filters.onChange}
        />
      )}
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
          {hasNextPage && (
            <li
              ref={sentinelRef}
              className="flex items-center justify-center gap-2 p-3 text-xs text-muted-foreground"
            >
              {loadMoreFailure ? (
                <>
                  <span role="alert">
                    More jobs could not be loaded. {loadMoreFailure.message}
                  </span>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={loadMoreFailure.retry}
                  >
                    Try again
                  </Button>
                </>
              ) : (
                <span role="status">
                  {loadingMore ? "Loading more…" : "More jobs"}
                </span>
              )}
            </li>
          )}
        </ul>
      )}
    </section>
  )
}
