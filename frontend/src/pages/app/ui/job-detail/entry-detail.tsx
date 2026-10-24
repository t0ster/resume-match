import { ArrowLeft, ChevronLeft, ChevronRight, X } from "lucide-react"
import { cn } from "cn"
import type { JobListItem } from "../../model/types"
import { IconAction } from "../shared/icon-action"
import { ClassifierFacts, MatchFacts } from "./entry-facts"
import { JobHeader } from "./job-header"

const titleId = "job-detail-title"

/**
 * Reading pane for an open job, built from its job list item only: row posting facts, match counts
 * and row classifier scores. Rendered only after the reader opens a job, on the client.
 */
export function EntryDetail({
  item,
  position,
  onPrevious,
  onNext,
  onClose,
  className,
}: {
  item: JobListItem
  /** Undefined when the open job is not in the current folder. */
  position: { index: number; total: number } | undefined
  onPrevious: (() => void) | undefined
  onNext: (() => void) | undefined
  onClose: () => void
  className?: string
}) {
  return (
    <article
      aria-labelledby={titleId}
      className={cn("flex min-h-0 flex-col", className)}
    >
      <div
        role="toolbar"
        aria-label="Job navigation"
        className="flex h-12 shrink-0 items-center gap-0.5 border-b px-2"
      >
        <IconAction
          label="Back to list"
          onClick={onClose}
          className="md:hidden"
        >
          <ArrowLeft />
        </IconAction>
        <div className="ml-auto flex items-center gap-0.5">
          {position && (
            <span className="mr-2 hidden text-xs text-muted-foreground tabular-nums sm:inline">
              {position.index + 1} of {position.total}
            </span>
          )}
          <IconAction
            label="Newer (K)"
            disabled={!onPrevious}
            onClick={onPrevious}
          >
            <ChevronLeft />
          </IconAction>
          <IconAction label="Older (J)" disabled={!onNext} onClick={onNext}>
            <ChevronRight />
          </IconAction>
          <IconAction
            label="Close (Esc)"
            onClick={onClose}
            className="hidden md:inline-flex"
          >
            <X />
          </IconAction>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-3xl space-y-8 px-6 py-6 lg:px-8">
          <JobHeader item={item} titleId={titleId} />
          <MatchFacts match={item.match} />
          <ClassifierFacts scores={item.scores} />
          <p className="text-xs text-muted-foreground">
            The job description, posting link and criterion assessments are not
            shown here yet · {item.id}
          </p>
        </div>
      </div>
    </article>
  )
}
