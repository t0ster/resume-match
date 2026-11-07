import { useCallback, useEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileUser,
  LoaderCircle,
  X,
} from "lucide-react"
import { cn } from "cn"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import type {
  JobDetail,
  JobListItem,
  ResumeMatchItem,
  ResumePickerItem,
} from "../../model/types"
import { longDate, monthLabel } from "../../model/format"
import { useJobDetail } from "../../state/use-job-detail"
import type {
  JobDetailState,
  MatchDetailState,
} from "../../state/use-job-detail"
import { Button } from "#components/ui/button"
import { RefreshFailure } from "../refresh-failure"
import { IconAction } from "../shared/icon-action"
import { MatchFacts } from "./entry-facts"
import { DebugMetadata } from "./debug-metadata"
import { CriteriaSection } from "./criteria-section"
import { JobHeader } from "./job-header"
import { JobNoteEditor } from "./job-note-editor"
import { VersionComparison } from "./version-comparison"
import { JobActionButtons } from "../shared/job-action-buttons"
import type { JobActions } from "../../state/use-job-actions"
import { MarkdownContent } from "#components/ui/markdown-content"
import { resumeVersionQueryOptions } from "#pages/app/api/app.queries.ts"
import { ResumePanel } from "./resume-panel"
import type { ResumeCitation } from "./resume-panel"

const titleId = "job-detail-title"

/**
 * Reading pane for one job: row facts immediately, then the job's read and the inspected version's
 * match read. Choosing another resume, or a new best version, reloads only the match; the note
 * draft and job content stay mounted. Choosing another resume never changes the list.
 */
export function EntryDetail({
  resumes,
  inspectedResumeId,
  onInspectedResumeChange,
  pickedVersionId,
  onPickedVersionChange,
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
  /** Version picked in Compare versions (from the URL); ignored unless of the inspected resume. */
  pickedVersionId: string | undefined
  onPickedVersionChange: (resumeVersionId: string) => void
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
  const inspected = item.matches.find(
    (match) => match.resumeId === inspectedResumeId
  )
  const inspectedResume = resumes.find(
    (candidate) => candidate.id === inspectedResumeId
  )
  // The picked version when it is a row of Compare versions; else the best one.
  const selectedVersionId =
    inspectedResume &&
    inspectedResume.versions.length > 1 &&
    inspectedResume.versions.some(({ id }) => id === pickedVersionId)
      ? pickedVersionId
      : inspected?.resumeVersionId
  const { job, match } = useJobDetail(item.id, selectedVersionId)
  const selectedMatch =
    job.kind === "loaded"
      ? job.detail.versionMatches.find(
          (candidate) => candidate.resumeVersionId === selectedVersionId
        )
      : undefined
  // The list's match is the selected version's only when it is the best one.
  const shownMatch =
    selectedMatch ??
    (inspected?.resumeVersionId === selectedVersionId ? inspected : undefined)
  const detail: JobDetail | undefined =
    job.kind === "loaded" && match.kind === "loaded"
      ? { ...job.detail, ...match.detail }
      : undefined
  const titles = new Map(resumes.map((resume) => [resume.id, resume.title]))
  // Read the selected version's lines up front so opening the panel is instant.
  useQuery({
    ...resumeVersionQueryOptions(selectedVersionId ?? ""),
    enabled: selectedVersionId !== undefined,
  })
  const [preview, setPreview] = useState<
    { versionId: string; citation?: ResumeCitation } | undefined
  >()
  // Line ids are per version: the open panel follows the selected version without a highlight.
  if (preview && selectedVersionId && preview.versionId !== selectedVersionId)
    setPreview({ versionId: selectedVersionId })
  const closePreview = useCallback(() => setPreview(undefined), [])
  // The control that opened the panel gets focus back once it closes and the content is not inert.
  const opener = useRef<HTMLElement | null>(null)
  const content = useRef<HTMLDivElement>(null)
  const openResumeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (preview) return
    // A version switch may have unmounted the opener (e.g. its citation); fall back to Open resume.
    const target = opener.current?.isConnected
      ? opener.current
      : opener.current && openResumeButton.current
    target?.focus()
    opener.current = null
  }, [preview])
  const openPreview = (citation?: ResumeCitation) => {
    if (selectedVersionId === undefined) return
    if (!preview && document.activeElement instanceof HTMLElement)
      opener.current = document.activeElement
    setPreview({ versionId: selectedVersionId, citation })
  }
  const showVersions =
    inspectedResume !== undefined && inspectedResume.versions.length > 1
  const openResume = selectedVersionId !== undefined &&
    job.kind === "loaded" && (
      <Button
        ref={openResumeButton}
        variant="outline"
        size="sm"
        onClick={() => openPreview()}
      >
        <BookOpen aria-hidden="true" />
        Open resume
      </Button>
    )
  const selectedVersion = inspectedResume?.versions.find(
    ({ id }) => id === selectedVersionId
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
          <IconAction label="Newer" disabled={!onPrevious} onClick={onPrevious}>
            <ChevronLeft />
          </IconAction>
          <IconAction label="Older" disabled={!onNext} onClick={onNext}>
            <ChevronRight />
          </IconAction>
          <IconAction
            label="Close"
            onClick={onClose}
            className="hidden md:inline-flex"
          >
            <X />
          </IconAction>
        </div>
      </div>
      <div className="@container relative flex min-h-0 flex-1">
        <div
          ref={content}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <div className="mx-auto max-w-3xl space-y-8 px-6 py-6 lg:px-8">
            <JobHeader
              item={item}
              detail={job.kind === "loaded" ? job.detail : undefined}
              titleId={titleId}
            />
            <section aria-labelledby="match-heading" className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                <div>
                  <h3 id="match-heading" className="text-sm font-semibold">
                    Match
                  </h3>
                  {detail?.matchStatus === "ready" && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      As of {monthLabel(detail.asOf)}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!showVersions && openResume}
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
              </div>
              {showVersions &&
                selectedVersionId !== undefined &&
                job.kind === "loaded" && (
                  <VersionComparison
                    resume={inspectedResume}
                    versionMatches={job.detail.versionMatches}
                    selectedVersionId={selectedVersionId}
                    onSelect={onPickedVersionChange}
                    openResume={openResume}
                  />
                )}
              {detail ? (
                <MatchFacts
                  detail={detail}
                  scores={{ ...shownMatch?.scores }}
                  noMatch={
                    item.matches.length > 0
                      ? "No match for this version yet."
                      : "No resume has a match for this job."
                  }
                />
              ) : (
                job.kind === "loaded" && <MatchPending match={match} />
              )}
              {match.kind === "loaded" && match.refreshFailure && (
                <RefreshFailure what="match" failure={match.refreshFailure} />
              )}
            </section>
            <DetailContent
              state={job}
              detail={detail}
              jobId={item.id}
              writing={writing}
              inspected={shownMatch}
              onCite={openPreview}
            />
          </div>
        </div>
        {preview && selectedVersionId !== undefined && (
          <ResumePanel
            resumeVersionId={selectedVersionId}
            title={`${inspectedResume?.title ?? "Resume"} · ${selectedVersion?.title ?? "Version"}`}
            citation={preview.citation}
            onClose={closePreview}
            covered={content}
          />
        )}
      </div>
    </article>
  )
}

/** The match section while its read loads or after it failed; the job's content stays shown. */
function MatchPending({ match }: { match: MatchDetailState }) {
  if (match.kind === "failed")
    return (
      <div role="alert" className="space-y-3">
        <p className="text-sm text-red-700">
          The match could not be loaded. {match.failure.message}
        </p>
        <Button variant="outline" onClick={match.failure.retry}>
          Try again
        </Button>
      </div>
    )
  return (
    <p
      role="status"
      className="flex items-center gap-2 text-sm text-muted-foreground"
    >
      <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
      Loading match…
    </p>
  )
}

/** Everything after the match: criteria, note, description and, in development, debug metadata. */
function DetailContent({
  state,
  detail: matchDetail,
  jobId,
  writing,
  inspected,
  onCite,
}: {
  state: JobDetailState
  /** Undefined while the match loads; criteria wait for it. */
  detail: JobDetail | undefined
  jobId: JobListItem["id"]
  writing: boolean
  inspected: ResumeMatchItem | undefined
  onCite: (citation: ResumeCitation) => void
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
          {matchDetail && (
            <CriteriaSection detail={matchDetail} onCite={onCite} />
          )}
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
          {import.meta.env.DEV && (
            <DebugMetadata detail={detail} match={inspected} />
          )}
        </>
      )
    }
  }
}
