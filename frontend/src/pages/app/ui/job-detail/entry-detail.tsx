import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileUser,
  LoaderCircle,
  X,
} from "lucide-react"
import { cn } from "cn"
import { useSearch } from "@tanstack/react-router"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import type { JobListItem, ResumePickerItem } from "../../model/types"
import { longDate, monthLabel } from "../../model/format"
import { useJobDetail } from "../../state/use-job-detail"
import type { JobDetailState } from "../../state/use-job-detail"
import { Button } from "#components/ui/button"
import { RefreshFailure } from "../refresh-failure"
import { IconAction } from "../shared/icon-action"
import { ClassifierFacts, MatchFacts } from "./entry-facts"
import { CriteriaSection } from "./criteria-section"
import { JobHeader } from "./job-header"
import { JobNoteEditor } from "./job-note-editor"
import {
  MatchSummaryPrototype,
  type MatchView,
} from "./match-summary-prototype/match-summary-prototype"
import { MatchSummarySwitcher } from "./match-summary-prototype/match-summary-switcher"
import { JobActionButtons } from "../shared/job-action-buttons"
import type { JobActions } from "../../state/use-job-actions"
import { MarkdownContent } from "#components/ui/markdown-content"

const titleId = "job-detail-title"

/**
 * Reading pane for one job: row facts immediately, actual content from one detail read for the
 * inspected resume's match. Choosing another resume never changes the list. Mounted only after
 * the reader opens a job, with a cache isolated by job and inspected resume.
 */
export function EntryDetail({
  resumes,
  inspectedResumeId,
  onInspectedResumeChange,
  item,
  actions,
  writing,
  inTrash,
  onMarkUnseen,
  position,
  onPrevious,
  onNext,
  onClose,
  className,
}: {
  resumes: ReadonlyArray<ResumePickerItem>
  /** The resume whose match is shown; undefined when the job has no match. */
  inspectedResumeId: string | undefined
  onInspectedResumeChange: (resumeId: string) => void
  item: JobListItem
  actions: Omit<JobActions, "pending">
  writing: boolean
  inTrash: boolean
  onMarkUnseen: () => void
  /** Undefined when the open job is not in the current folder. */
  position: { index: number; total: number } | undefined
  onPrevious: (() => void) | undefined
  onNext: (() => void) | undefined
  onClose: () => void
  className?: string
}) {
  const state = useJobDetail(item.id, inspectedResumeId)
  const inspected = item.matches.find(
    (match) => match.resumeId === inspectedResumeId
  )
  const titles = new Map(resumes.map((resume) => [resume.id, resume.title]))
  // PROTOTYPE: see branch prototype/match-summary; no param keeps the current UI.
  const matchView: MatchView = useSearch({ from: "/" }).matchView ?? "current"
  const prototypeDetail =
    matchView !== "current" &&
    state.kind === "loaded" &&
    state.detail.matchStatus === "ready"
      ? state.detail
      : undefined
  const matchHeading = (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div>
        <h3 id="match-heading" className="text-sm font-semibold">
          Match
        </h3>
        {state.kind === "loaded" && state.detail.matchStatus === "ready" && (
          <p className="mt-1 text-xs text-muted-foreground">
            As of {monthLabel(state.detail.asOf)}
          </p>
        )}
      </div>
      {item.matches.length > 0 && (
        <Select
          items={item.matches.map(({ resumeId }) => ({
            value: resumeId,
            label: titles.get(resumeId) ?? "Resume",
          }))}
          value={inspectedResumeId ?? null}
          onValueChange={(value) =>
            value !== null && onInspectedResumeChange(value)
          }
        >
          <SelectTrigger
            size="sm"
            aria-label="Resume"
            className="max-w-64 min-w-40"
          >
            <FileUser className="text-muted-foreground" />
            <SelectValue placeholder="Choose a resume" />
          </SelectTrigger>
          <SelectContent>
            {item.matches.map(({ resumeId }) => (
              <SelectItem key={resumeId} value={resumeId}>
                {titles.get(resumeId) ?? "Resume"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  )
  return (
    <article
      aria-labelledby={titleId}
      className={cn("flex min-h-0 flex-col", className)}
    >
      <div
        role="toolbar"
        aria-label="Job actions and navigation"
        className="flex min-h-12 shrink-0 flex-wrap items-center gap-0.5 border-b px-2"
      >
        <IconAction
          label="Back to list"
          onClick={onClose}
          className="md:hidden"
        >
          <ArrowLeft />
        </IconAction>
        <JobActionButtons
          kind="open-job"
          item={item}
          actions={actions}
          disabled={writing}
          inTrash={inTrash}
          onMarkUnseen={onMarkUnseen}
        />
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
        <div
          className={cn(
            "mx-auto space-y-8 px-6 py-6 lg:px-8",
            // The split-pane prototype needs room for its score aside.
            matchView === "C" ? "max-w-5xl" : "max-w-3xl"
          )}
        >
          <JobHeader
            item={item}
            detail={state.kind === "loaded" ? state.detail : undefined}
            titleId={titleId}
          />
          {prototypeDetail && matchView !== "current" ? (
            <MatchSummaryPrototype
              view={matchView}
              detail={prototypeDetail}
              scores={{ ...inspected?.scores }}
              heading={matchHeading}
              resumeTitle={
                (inspected && titles.get(inspected.resumeId)) ?? "Resume"
              }
            />
          ) : (
            <section aria-labelledby="match-heading" className="space-y-3">
              {matchHeading}
              {state.kind === "loaded" && (
                <MatchFacts
                  detail={state.detail}
                  scores={{ ...inspected?.scores }}
                />
              )}
            </section>
          )}
          <DetailContent
            state={state}
            jobId={item.id}
            writing={writing}
            showCriteria={!prototypeDetail}
          />
          {import.meta.env.DEV && <MatchSummarySwitcher current={matchView} />}
        </div>
      </div>
    </article>
  )
}

/** Everything after the match: criteria, classifiers, note and description. */
function DetailContent({
  state,
  jobId,
  writing,
  showCriteria,
}: {
  state: JobDetailState
  jobId: JobListItem["id"]
  writing: boolean
  /** False while a match summary prototype renders the criteria itself. */
  showCriteria: boolean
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
          Job details unavailable. The job may no longer be accessible.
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
          {showCriteria && <CriteriaSection detail={detail} />}
          <ClassifierFacts scores={detail.scores} detail={detail} />
          <JobNoteEditor jobId={jobId} note={detail.note} disabled={writing} />
          <section
            aria-labelledby="job-description-heading"
            className="space-y-3"
          >
            <h3 id="job-description-heading" className="text-sm font-semibold">
              Job description
            </h3>
            <MarkdownContent
              markdown={detail.jobMarkdown || "No description available."}
              className="text-sm leading-6 break-words text-foreground/90"
            />
            <p className="text-xs text-muted-foreground">
              Last fetched {longDate(detail.lastFetchedAt)} · {jobId}
            </p>
          </section>
        </>
      )
    }
  }
}
