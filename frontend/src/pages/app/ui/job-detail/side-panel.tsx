import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { FilePenLine, LoaderCircle } from "lucide-react"
import { cn } from "cn"
import { CopyButton } from "#components/ui/copy-button"
import { MarkdownContent } from "#components/ui/markdown-content"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import { resumeVersionQueryOptions } from "#pages/app/api/app.queries.ts"
import { IconAction } from "../shared/icon-action"
import { ResumeExportActions } from "./resume-export-actions"
import { NonMatchableEditor } from "./non-matchable-editor"
import { VersionEditor } from "./version-editor"
import { VersionMenu } from "./version-menu"
import { VersionTitleEditor } from "./version-title-editor"
import type { MatchingScope } from "@repo/backend/profile/schema"
import type { JobListItem } from "../../model/types"
import { VersionScope } from "./version-scope"

interface EditorControls {
  jobId: JobListItem["id"]
  editing: boolean
  onEditingChange: (editing: boolean) => void
  onReady: (versionId: string | undefined) => void
}

/** A cited line to scroll to and highlight, with its criterion's other cited lines. */
export interface ResumeCitation {
  line: string
  cited: ReadonlySet<string>
}

export type SideTab = "artifacts" | "resume"

/** The selected version to preview; citation is undefined when opened without one. */
export interface ResumePreview {
  matchingScope: MatchingScope
  /** Shown as Markdown, without line numbers; edited in place unless `matchingStopped`. */
  nonMatchable: boolean
  matchingStopped: boolean
  resumeId: string
  resumeVersionId: string
  /** The resume's original version; undefined until the resume is listed. */
  originalVersionId: string | undefined
  resumeTitle: string
  versionTitle: string
  citation: ResumeCitation | undefined
}

/**
 * The job pane's always-present Resume | Artifacts panel: a column beside the content when docked,
 * else a full-width block below it. Both tabs stay mounted, so an artifact draft and the resume's
 * scroll survive tab switches.
 */
export function SidePanel({
  docked,
  tab,
  onTabChange,
  artifacts,
  artifactsLabel,
  resume,
  onVersionChange,
  jobId,
  editing,
  onEditingChange,
  onReady,
}: {
  docked: boolean
  tab: SideTab
  onTabChange: (tab: SideTab) => void
  /** The Artifacts tab's content; it scrolls itself. */
  artifacts: ReactNode
  artifactsLabel: ReactNode
  /** Undefined when no version is selected; the Resume tab is then disabled. */
  resume: ResumePreview | undefined
  /** Shows another version of the same resume, e.g. a new or the original one. */
  onVersionChange: (resumeVersionId: string) => void
} & EditorControls) {
  return (
    <aside
      aria-label="Job side panel"
      className={cn(
        "flex flex-col bg-background",
        // Docked, the resizable panel sets the width and its handle draws the border.
        docked ? "h-full" : "h-[80vh] shrink-0 border-t"
      )}
    >
      <Tabs
        // Without a version the Resume tab is disabled: show Artifacts instead.
        value={resume ? tab : "artifacts"}
        onValueChange={(value: SideTab) => onTabChange(value)}
        className="min-h-0 flex-1 gap-0"
      >
        <div className="flex min-h-12 shrink-0 items-center border-b px-2">
          <TabsList variant="line">
            <TabsTrigger value="resume" disabled={!resume}>
              Resume
            </TabsTrigger>
            <TabsTrigger value="artifacts">{artifactsLabel}</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent
          value="artifacts"
          keepMounted
          className="flex min-h-0 flex-col"
        >
          {artifacts}
        </TabsContent>
        <TabsContent
          value="resume"
          keepMounted
          className="flex min-h-0 flex-col"
        >
          {/* Keyed: another version remounts at the top. */}
          {resume && (
            <ResumeLines
              key={resume.resumeVersionId}
              {...resume}
              onVersionChange={onVersionChange}
              jobId={jobId}
              editing={editing}
              onEditingChange={onEditingChange}
              onReady={onReady}
            />
          )}
        </TabsContent>
      </Tabs>
    </aside>
  )
}

/** One version's numbered lines, as criteria cite them; a citation scrolls to and focuses its line. */
function ResumeLines({
  resumeId,
  resumeVersionId,
  originalVersionId,
  resumeTitle,
  versionTitle,
  citation,
  onVersionChange,
  matchingScope,
  nonMatchable,
  matchingStopped,
  jobId,
  editing,
  onEditingChange,
  onReady,
}: ResumePreview & {
  onVersionChange: (resumeVersionId: string) => void
} & EditorControls) {
  const [renaming, setRenaming] = useState(false)
  const version = useQuery(resumeVersionQueryOptions(resumeVersionId))
  const scroller = useRef<HTMLDivElement>(null)
  const cited = useRef<HTMLLIElement>(null)
  const ready = version.data?.status === "ready" ? version.data : undefined
  const markdown = ready?.markdown
  const lines = ready?.structured?.lines
  const editableInPlace = nonMatchable && !matchingStopped
  useEffect(() => {
    onReady(markdown !== undefined ? resumeVersionId : undefined)
    return () => onReady(undefined)
  }, [markdown, onReady, resumeVersionId])

  // Each citation is a new object, so citing the same line again scrolls back to it.
  useEffect(() => {
    const box = scroller.current
    const li = cited.current
    if (!lines || !box || !li) return
    // Centre within the panel only: scrollIntoView would also scroll overflow-hidden ancestors.
    box.scrollTop +=
      li.getBoundingClientRect().top -
      box.getBoundingClientRect().top -
      (box.clientHeight - li.offsetHeight) / 2
    // Stacked below the content, the panel itself may be out of view; docked, a no-op.
    li.scrollIntoView({ block: "nearest" })
    li.focus({ preventScroll: true })
  }, [citation, lines])

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b py-1 pr-2 pl-4">
        {renaming ? (
          <div className="flex min-w-0 flex-1 items-center gap-1 text-sm font-semibold">
            <span className="shrink-0">{resumeTitle} ·</span>
            <VersionTitleEditor
              resumeVersionId={resumeVersionId}
              title={versionTitle}
              onDone={() => setRenaming(false)}
            />
          </div>
        ) : (
          <h3 className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-sm font-semibold">
            <VersionScope
              scope={matchingScope}
              nonMatchable={nonMatchable}
              matchingStopped={matchingStopped}
            />
            <span
              className="truncate"
              title={`${resumeTitle} · ${versionTitle}`}
            >
              {resumeTitle} · {versionTitle}
            </span>
          </h3>
        )}
        <div className="flex shrink-0 items-center gap-1">
          {markdown !== undefined && !editing && (
            <IconAction
              label={editableInPlace ? "Edit version" : "Edit as new version"}
              onClick={() => onEditingChange(true)}
            >
              <FilePenLine aria-hidden="true" />
            </IconAction>
          )}
          {ready && (
            <>
              <ResumeExportActions
                resumeVersionId={resumeVersionId}
                versionTitle={versionTitle}
              />
              <Tooltip>
                <TooltipTrigger render={<span className="inline-flex" />}>
                  <CopyButton value={ready.markdown} label="Copy Markdown" />
                </TooltipTrigger>
                <TooltipContent>Copy Markdown</TooltipContent>
              </Tooltip>
            </>
          )}
          {originalVersionId !== undefined && (
            <VersionMenu
              resumeVersionId={resumeVersionId}
              title={versionTitle}
              deletable={resumeVersionId !== originalVersionId}
              onRename={() => setRenaming(true)}
              onDeleted={() => onVersionChange(originalVersionId)}
              matchingScope={matchingScope}
              nonMatchable={nonMatchable}
              matchingStopped={matchingStopped}
            />
          )}
        </div>
      </div>
      {ready && editing && editableInPlace ? (
        <NonMatchableEditor
          resumeVersionId={resumeVersionId}
          markdown={ready.markdown}
          jobId={jobId}
          onDone={() => onEditingChange(false)}
        />
      ) : markdown !== undefined && editing ? (
        <VersionEditor
          resumeId={resumeId}
          versionTitle={versionTitle}
          markdown={markdown}
          onCancel={() => onEditingChange(false)}
          onCreated={onVersionChange}
          jobId={jobId}
        />
      ) : (
        <div
          ref={scroller}
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain py-3"
        >
          {ready && !ready.structured ? (
            <MarkdownContent
              markdown={ready.markdown}
              // Same compact look as a version's numbered lines.
              className="markdown-compact px-4 text-xs leading-5"
            />
          ) : lines ? (
            <ol aria-label="Resume lines" className="text-xs leading-5">
              {lines.map((line) => (
                <li
                  key={line.id}
                  ref={line.id === citation?.line ? cited : undefined}
                  tabIndex={line.id === citation?.line ? -1 : undefined}
                  aria-current={line.id === citation?.line || undefined}
                  className={cn(
                    "flex gap-3 px-4 py-0.5 outline-none",
                    line.id === citation?.line
                      ? "bg-amber-200 dark:bg-amber-800"
                      : citation?.cited.has(line.id) &&
                          "bg-amber-50 dark:bg-amber-950"
                  )}
                >
                  <span className="w-8 shrink-0 text-right font-mono text-muted-foreground/70 select-none">
                    {line.id}
                  </span>
                  {/* Lines keep inline Markdown; render each like criterion evidence does. */}
                  <div className="markdown-compact min-w-0 flex-1 break-words">
                    <MarkdownContent markdown={line.text} />
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p
              role={version.isError ? "alert" : "status"}
              className="flex items-center gap-2 px-4 text-sm text-muted-foreground"
            >
              {version.isPending ? (
                <>
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-4 animate-spin"
                  />
                  Loading resume…
                </>
              ) : version.isError ? (
                `The resume could not be loaded. ${version.error.message}`
              ) : version.data === null ? (
                "This resume version is no longer available."
              ) : version.data.status === "processing" ? (
                "This version is still processing; its text appears once ready."
              ) : (
                "This version failed to process; it has no text."
              )}
            </p>
          )}
        </div>
      )}
    </>
  )
}
