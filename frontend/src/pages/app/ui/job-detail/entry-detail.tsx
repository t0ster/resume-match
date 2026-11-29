import { useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useDefaultLayout } from "react-resizable-panels"
import {
  ArrowLeft,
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
  SelectGroup,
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
import { appliedVersionChoices, versionsForJob } from "../../model/resume-scope"
import { useJobDetail } from "../../state/use-job-detail"
import type {
  JobDetailState,
  MatchDetailState,
} from "../../state/use-job-detail"
import { Button } from "#components/ui/button"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "#components/ui/resizable"
import { RefreshFailure } from "../refresh-failure"
import { IconAction } from "../shared/icon-action"
import { MatchFacts } from "./entry-facts"
import { DebugMetadata } from "./debug-metadata"
import { CriteriaSection } from "./criteria-section"
import { AppliedVersion } from "./applied-version"
import { JobHeader } from "./job-header"
import { ArtifactsTabLabel, JobArtifacts } from "./job-artifacts"
import { VersionComparison } from "./version-comparison"
import { JobActionButtons } from "../shared/job-action-buttons"
import type { JobActions } from "../../state/use-job-actions"
import { MarkdownContent } from "#components/ui/markdown-content"
import { SidePanel } from "./side-panel"
import type { ResumeCitation, SideTab } from "./side-panel"
import type { ArtifactEditor } from "../../model/artifacts"

const titleId = "job-detail-title"

/** Docked minimums: the job column keeps the criteria usable, the side panel its lines. */
const contentMinRem = 24
const sideMinRem = 20
/** The docked group's panel ids; the saved layout is keyed by them. */
const panelIds = { content: "content", side: "side" } as const
/** The resize handle's width (w-px). */
const handlePx = 1

/**
 * Reading pane for one job: row facts immediately, then the job's read and the inspected version's
 * match read. Choosing another resume, or a new best version, reloads only the match; the artifact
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
  const [editingVersionId, setEditingVersionId] = useState<string>()
  const [readyVersionId, setReadyVersionId] = useState<string>()
  const selectVersion = (id: string) => {
    setEditingVersionId(undefined)
    onPickedVersionChange(id)
  }
  const inspected = item.matches.find(
    (match) => match.resumeId === inspectedResumeId
  )
  const sourceResume = resumes.find(
    (candidate) => candidate.id === inspectedResumeId
  )
  const inspectedResume = sourceResume && {
    ...sourceResume,
    versions: versionsForJob(sourceResume.versions, item.id),
  }
  const selectedVersionId =
    inspectedResume?.versions.find(({ id }) => id === pickedVersionId)?.id ??
    inspectedResume?.versions.find(
      ({ id }) => id === inspected?.resumeVersionId
    )?.id ??
    inspectedResume?.versions[0]?.id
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
  const body = useRef<HTMLElement>(null)
  const [docked, setDocked] = useState(false)
  // Measured before paint, so a docked panel never flashes stacked.
  useLayoutEffect(() => {
    const element = body.current
    if (!element) return
    const sync = () => {
      const rem = parseFloat(
        getComputedStyle(document.documentElement).fontSize
      )
      // Dock only when both panel minimums and the handle fit.
      setDocked(
        element.clientWidth >= (contentMinRem + sideMinRem) * rem + handlePx
      )
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  // Lives here, not in the editor: docking or stacking the side panel remounts the editor.
  const [artifactEditor, setArtifactEditor] = useState<ArtifactEditor>()
  const [tab, setTab] = useState<SideTab>("resume")
  const [citation, setCitation] = useState<
    { versionId: string; citation: ResumeCitation } | undefined
  >()
  // Line ids are per version: the Resume tab follows the selected version without a highlight.
  if (citation && citation.versionId !== selectedVersionId)
    setCitation(undefined)
  const cite = (cited: ResumeCitation) => {
    if (selectedVersionId === undefined) return
    setTab("resume")
    setCitation({ versionId: selectedVersionId, citation: cited })
  }
  const selectedVersion = inspectedResume?.versions.find(
    ({ id }) => id === selectedVersionId
  )
  const content = (
    <div className="space-y-8 px-6 py-6 lg:px-8">
      <JobHeader
        item={item}
        detail={job.kind === "loaded" ? job.detail : undefined}
        titleId={titleId}
      />
      {item.applied && (
        <AppliedVersion
          item={item}
          resumes={resumes}
          recordedTitles={
            job.kind === "loaded" ? job.detail.appliedResumeVersion : null
          }
          shownVersionId={selectedVersionId}
          disabled={writing}
          setAppliedResumeVersion={actions.setAppliedResumeVersion}
          onShow={(resumeId, resumeVersionId) => {
            if (resumeId !== inspectedResumeId)
              onInspectedResumeChange(resumeId)
            onPickedVersionChange(resumeVersionId)
          }}
        />
      )}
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
                <SelectGroup>
                  {item.matches.map(({ resumeId }) => (
                    <SelectItem key={resumeId} value={resumeId}>
                      {titles.get(resumeId) ?? "Resume"}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
        </div>
        {inspectedResume &&
          selectedVersionId !== undefined &&
          job.kind === "loaded" && (
            <VersionComparison
              resume={inspectedResume}
              versionMatches={job.detail.versionMatches}
              selectedVersionId={selectedVersionId}
              onSelect={selectVersion}
              // An export-only version is edited in place, never copied into a new version.
              canCreate={
                readyVersionId === selectedVersionId &&
                (!selectedVersion?.nonMatchable ||
                  selectedVersion.matchingStopped)
              }
              onNewVersion={() => {
                setTab("resume")
                setEditingVersionId(selectedVersionId)
              }}
            />
          )}
        {detail ? (
          <MatchFacts
            detail={detail}
            scores={{ ...shownMatch?.scores }}
            noMatch={
              // Matching skips trashed and archived jobs until they come back.
              selectedVersion?.matchingStopped
                ? "Matching of this version stopped before this job."
                : selectedVersion?.nonMatchable
                  ? "This version is not matched."
                  : item.trashed
                    ? "Not matched while in Trash."
                    : item.archived
                      ? "Not matched while archived."
                      : item.matches.length > 0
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
        inspected={shownMatch}
        assess={
          // Matching skips trashed and archived jobs; a non-matchable version is never matched.
          inspectedResumeId === undefined ||
          item.trashed ||
          item.archived ||
          selectedVersion?.nonMatchable
            ? undefined
            : { resumeId: inspectedResumeId, jobId: item.id }
        }
        onCite={cite}
      />
    </div>
  )
  const sidePanel = (
    <SidePanel
      key={item.id}
      jobId={item.id}
      editing={editingVersionId === selectedVersionId}
      onEditingChange={(editing) =>
        setEditingVersionId(editing ? selectedVersionId : undefined)
      }
      onReady={setReadyVersionId}
      docked={docked}
      tab={tab}
      onTabChange={setTab}
      artifactsLabel={<ArtifactsTabLabel count={item.artifactCount} />}
      artifacts={
        job.kind === "loaded" ? (
          <JobArtifacts
            jobId={item.id}
            artifacts={job.detail.artifacts}
            editor={artifactEditor}
            onEditorChange={setArtifactEditor}
          />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            {job.kind === "loading"
              ? "Loading artifacts…"
              : "Artifacts are unavailable while job details are."}
          </p>
        )
      }
      onVersionChange={selectVersion}
      resume={
        selectedVersion === undefined || inspectedResumeId === undefined
          ? undefined
          : {
              resumeId: inspectedResumeId,
              resumeVersionId: selectedVersion.id,
              originalVersionId: sourceResume?.versions.find(
                ({ parentId }) => parentId === null
              )?.id,
              matchingScope: selectedVersion.matchingScope,
              nonMatchable: selectedVersion.nonMatchable,
              matchingStopped: selectedVersion.matchingStopped,
              resumeTitle: inspectedResume?.title ?? "Resume",
              versionTitle: selectedVersion.title,
              citation: citation?.citation,
            }
      }
    />
  )
  return (
    <article
      ref={body}
      aria-labelledby={titleId}
      className={cn("flex min-h-0 flex-col", className)}
    >
      <div
        role="toolbar"
        aria-label="Job actions and navigation"
        // A fixed single row; narrow, secondary actions move into "More actions".
        className="@container/job-toolbar flex h-12 shrink-0 items-center gap-0.5 border-b px-2"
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
          appliedWith={{
            choices: appliedVersionChoices(resumes, item.id),
            shownVersionId: selectedVersionId,
          }}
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
      {docked ? (
        <DockedLayout
          content={
            <div className="h-full overflow-y-auto overscroll-contain">
              {content}
            </div>
          }
          side={sidePanel}
        />
      ) : (
        // Stacked: the panel follows the content.
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          {content}
          {sidePanel}
        </div>
      )}
    </article>
  )
}

/**
 * localStorage, minus saved layouts that are not JSON objects: the library runs `JSON.parse` and
 * `Object.values` on them unguarded and would crash (it checks the values itself). An invalid
 * value falls back to the defaults and is overwritten by the next resize.
 */
const validatedLayoutStorage = {
  getItem: (key: string) => {
    const item = localStorage.getItem(key)
    try {
      const layout: unknown = item === null ? null : JSON.parse(item)
      return typeof layout === "object" && layout !== null ? item : null
    } catch {
      return null
    }
  },
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
}

/**
 * Docked: content and side panel scroll side by side, split by a handle. Rendered only after the
 * client measures the pane, so the stored width never meets server HTML.
 */
function DockedLayout({
  content,
  side,
}: {
  content: ReactNode
  side: ReactNode
}) {
  const layout = useDefaultLayout({
    id: "job-detail-side-panel",
    storage: validatedLayoutStorage,
  })
  return (
    <ResizablePanelGroup
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
      className="min-h-0 flex-1"
    >
      <ResizablePanel id={panelIds.content} minSize={`${contentMinRem}rem`}>
        {content}
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel
        id={panelIds.side}
        defaultSize="40%"
        minSize={`${sideMinRem}rem`}
      >
        {side}
      </ResizablePanel>
    </ResizablePanelGroup>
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

/** Everything after the match: criteria, description and, in development, debug metadata. */
function DetailContent({
  state,
  detail: matchDetail,
  jobId,
  inspected,
  assess,
  onCite,
}: {
  state: JobDetailState
  /** Undefined while the match loads; criteria wait for it. */
  detail: JobDetail | undefined
  jobId: JobListItem["id"]
  assess: { resumeId: string; jobId: string } | undefined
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
            <CriteriaSection
              detail={matchDetail}
              assess={assess}
              onCite={onCite}
            />
          )}
          <section
            aria-labelledby="job-description-heading"
            className="space-y-3"
          >
            <h3 id="job-description-heading" className="text-sm font-semibold">
              Job description
            </h3>
            <MarkdownContent
              markdown={detail.jobMarkdown || "No description available."}
              className="max-w-prose text-sm leading-6 break-words text-foreground/90"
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
