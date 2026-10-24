import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  X,
} from "lucide-react"
import { cn } from "cn"
import type { JobListItem } from "../../model/types"
import { longDate } from "../../model/format"
import { useJobDetail } from "../../state/use-job-detail"
import type { JobDetailState } from "../../state/use-job-detail"
import { Button } from "#components/ui/button"
import { RefreshFailure } from "../refresh-failure"
import { IconAction } from "../shared/icon-action"
import { ClassifierFacts } from "./entry-facts"
import { CriteriaSection } from "./criteria-section"
import { JobHeader } from "./job-header"

const titleId = "job-detail-title"

/**
 * Reading pane for one resume's job: row facts immediately, actual content from one detail read.
 * Mounted only after the reader opens a job, with a cache isolated by resume and job.
 */
export function EntryDetail({
  resumeId,
  item,
  position,
  onPrevious,
  onNext,
  onClose,
  className,
}: {
  resumeId: string
  item: JobListItem
  /** Undefined when the open job is not in the current folder. */
  position: { index: number; total: number } | undefined
  onPrevious: (() => void) | undefined
  onNext: (() => void) | undefined
  onClose: () => void
  className?: string
}) {
  const state = useJobDetail(resumeId, item.id)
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
          <JobHeader
            item={item}
            detail={state.kind === "loaded" ? state.detail : undefined}
            titleId={titleId}
          />
          <DetailContent state={state} jobId={item.id} />
        </div>
      </div>
    </article>
  )
}

function DetailContent({
  state,
  jobId,
}: {
  state: JobDetailState
  jobId: string
}) {
  switch (state.kind) {
    case "loading":
      return (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-muted-foreground"
        >
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          Loading job details…
        </p>
      )
    case "unavailable":
      return (
        <p role="status" className="text-sm text-muted-foreground">
          Job details unavailable. The job or resume may no longer be
          accessible.
        </p>
      )
    case "failed":
      return (
        <div role="alert" className="space-y-3">
          <p className="text-sm text-red-700">
            Job details could not be loaded. {state.failure.message}
          </p>
          <Button variant="outline" onClick={state.failure.retry}>
            Try again
          </Button>
        </div>
      )
    case "loaded": {
      const { detail } = state
      return (
        <>
          {state.refreshFailure && (
            <RefreshFailure what="job details" failure={state.refreshFailure} />
          )}
          <CriteriaSection detail={detail} />
          <ClassifierFacts detail={detail} />
          <section aria-labelledby="note-heading" className="space-y-3">
            <h3 id="note-heading" className="text-sm font-semibold">
              Note
            </h3>
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">
              {detail.note ?? "No note."}
            </p>
          </section>
          <section
            aria-labelledby="job-description-heading"
            className="space-y-3"
          >
            <h3 id="job-description-heading" className="text-sm font-semibold">
              Job description
            </h3>
            {/* Untrusted job Markdown is text, never HTML. */}
            <pre className="font-sans text-sm leading-6 break-words whitespace-pre-wrap text-foreground/90">
              {detail.jobMarkdown || "No description available."}
            </pre>
            <p className="text-xs text-muted-foreground">
              Last fetched {longDate(detail.lastFetchedAt)} · {jobId}
            </p>
          </section>
        </>
      )
    }
  }
}
