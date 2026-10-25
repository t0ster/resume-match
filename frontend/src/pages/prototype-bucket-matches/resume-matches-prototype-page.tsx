import { useRef, useState } from "react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { Toaster } from "#components/ui/sonner"
import { TooltipProvider } from "#components/ui/tooltip"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { folderEmptyMessage, folderTitle } from "../dev-triage/model/folders"
import { JobDetail } from "../dev-triage/ui/job-detail/job-detail"
import { NoJobOpen } from "../dev-triage/ui/job-detail/no-job-open"
import { JobList } from "../dev-triage/ui/job-list/job-list"
import { FolderPicker } from "../dev-triage/ui/sidebar/folder-picker"
import { TriageSidebar } from "../dev-triage/ui/sidebar/triage-sidebar"
import { CreateLabel } from "../dev-triage/ui/sidebar/create-label"
import { TriageHeader } from "../dev-triage/ui/triage-header"
import { useShortcuts } from "../dev-triage/ui/shortcuts/use-shortcuts"
import {
  prototypeResumes,
  prototypeBestVersionEvaluation,
} from "./resume-matches-prototype-data"
import { PrototypeVersionComparison } from "./prototype-version-comparison"
import { usePrototypeTriage } from "./use-prototype-triage"
import { PrototypeScopeSummary } from "./prototype-resume-scope"

/** Chosen C prototype: shared triage, resume views, version matches and full triage interactions. */
export function ResumeMatchesPrototypePage() {
  const {
    store,
    view,
    actions,
    resume,
    version,
    viewResumeId,
    selectResume,
    selectVersion,
    selectView,
    countForResume,
    scoreResumes,
  } = usePrototypeTriage()
  const [helpOpen, setHelpOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const { openEntry, openIndex, visible } = view

  useShortcuts({
    j: () => actions.step(1),
    k: () => actions.step(-1),
    x: actions.toggleOpenChecked,
    s: () =>
      openEntry && actions.single?.setStarred(!openEntry.triage.starredAt),
    h: () => openEntry && actions.single?.setHidden(!openEntry.triage.hiddenAt),
    u: actions.markOpenUnseen,
    a: () => actions.single?.setStage("applied"),
    "/": () => searchRef.current?.focus(),
    Escape: () => {
      if (helpOpen) setHelpOpen(false)
      else if (document.activeElement === searchRef.current)
        searchRef.current?.blur()
      else if (view.checked.size) view.setChecked(new Set())
      else view.setOpenJobId(undefined)
    },
    "?": () => setHelpOpen((current) => !current),
  })

  const resumeNavigation = (
    <section aria-label="Resume views" className="space-y-1 px-4">
      <h2 className="mb-2 text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
        Resumes
      </h2>
      <Button
        variant={viewResumeId === null ? "secondary" : "ghost"}
        aria-pressed={viewResumeId === null}
        onClick={() => selectView(null)}
        className="w-full justify-between px-2 tracking-normal normal-case"
      >
        All resumes <span>{countForResume(null)}</span>
      </Button>
      {prototypeResumes.map((item) => (
        <Button
          key={item.id}
          variant={viewResumeId === item.id ? "secondary" : "ghost"}
          aria-label={`Jobs for ${item.title}`}
          aria-pressed={viewResumeId === item.id}
          onClick={() => selectView(item.id)}
          className="h-auto w-full justify-between px-2 py-2 text-left tracking-normal whitespace-normal normal-case"
        >
          <span>
            {item.title}
            <span className="mt-1 block text-[10px] font-normal text-muted-foreground">
              {item.versions.length} versions
            </span>
          </span>
          <span>{countForResume(item.id)}</span>
        </Button>
      ))}
      <p className="pt-2 text-[11px] leading-4 text-muted-foreground">
        Views filter one shared list. Triage follows the job, not the resume or
        version.
      </p>
    </section>
  )

  return (
    <TooltipProvider delay={400}>
      <div className="flex h-dvh flex-col bg-sidebar text-foreground [--muted-foreground:var(--color-zinc-600)] dark:[--muted-foreground:var(--color-zinc-400)]">
        <TriageHeader
          query={view.query}
          onQueryChange={view.setQuery}
          searchRef={searchRef}
          helpOpen={helpOpen}
          onHelpOpenChange={setHelpOpen}
        />
        <p className="shrink-0 border-b px-4 pb-2 text-[11px] text-muted-foreground">
          Prototype · shared jobs and triage · resumes contain versions ·
          fictional data, nothing saved
        </p>
        <div className="flex flex-wrap gap-2 px-3 py-2 lg:hidden">
          <Select
            items={[
              { value: "all", label: "All resumes" },
              ...prototypeResumes.map((item) => ({
                value: item.id,
                label: item.title,
              })),
            ]}
            value={viewResumeId ?? "all"}
            onValueChange={(id) => {
              if (id === "all") selectView(null)
              else {
                const next = prototypeResumes.find((item) => item.id === id)
                if (next) selectView(next.id)
              }
            }}
          >
            <SelectTrigger aria-label="Resume view" className="h-9 flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All resumes</SelectItem>
              {prototypeResumes.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FolderPicker
            folder={view.folder}
            labels={store.labels}
            onChange={view.selectFolder}
          />
          <CreateLabel />
        </div>
        <div className="flex min-h-0 flex-1">
          <TriageSidebar
            className="hidden w-64 shrink-0 lg:flex"
            buckets={[]}
            bucketId={resume.id}
            onBucketChange={view.selectBucket}
            resumeNavigation={resumeNavigation}
            labels={store.labels}
            folder={view.folder}
            onFolderChange={view.selectFolder}
            countOf={view.countOf}
            allJobsInPipeline
          />
          <main className="flex min-w-0 flex-1 overflow-hidden bg-background lg:mr-3 lg:mb-3 lg:shadow-[0_0_0_1px_var(--border)]">
            <div
              className={cn(
                "flex min-h-0 w-full flex-col md:w-[22rem] md:shrink-0 md:border-r xl:w-[25rem]",
                openEntry && "hidden md:flex"
              )}
            >
              <JobList
                className="min-h-0 flex-1"
                title={folderTitle(view.folder, store.labels)}
                entries={visible}
                labels={store.labels}
                openJobId={view.openJobId}
                onOpen={actions.open}
                checked={view.checked}
                onCheckedChange={view.setChecked}
                sort={view.sort}
                onSortChange={view.setSort}
                onToggleStar={actions.toggleStar}
                bulk={actions.bulk}
                emptyMessage={folderEmptyMessage(view.folder, view.query)}
                showStage={
                  view.folder.kind !== "stage" && view.folder.kind !== "inbox"
                }
                renderMatchSummary={(entry) => (
                  <PrototypeScopeSummary
                    entry={entry}
                    resumes={scoreResumes}
                    onInspect={(next) => {
                      actions.open(entry.job.id)
                      selectResume(next)
                      const best = prototypeBestVersionEvaluation(
                        entry.job.id,
                        next
                      )
                      if (best.status === "ready") selectVersion(best.version)
                    }}
                  />
                )}
              />
            </div>
            {openEntry && view.bucket && actions.single ? (
              <JobDetail
                className="min-w-0 flex-1 [&_.font-mono]:text-muted-foreground"
                entry={openEntry}
                bucket={view.bucket}
                labels={store.labels}
                actions={actions.single}
                onMarkUnseen={actions.markOpenUnseen}
                onSaveNote={actions.saveOpenNote}
                position={{
                  index: Math.max(openIndex, 0),
                  total: visible.length,
                }}
                onPrevious={openIndex > 0 ? () => actions.step(-1) : undefined}
                onNext={
                  openIndex !== -1 && openIndex < visible.length - 1
                    ? () => actions.step(1)
                    : undefined
                }
                onClose={() => view.setOpenJobId(undefined)}
                matchContent={
                  <PrototypeVersionComparison
                    entry={openEntry}
                    resume={resume}
                    version={version}
                    onResumeChange={selectResume}
                    onVersionChange={selectVersion}
                  />
                }
              />
            ) : (
              <NoJobOpen
                bucketTitle={resume.title}
                className="hidden md:flex"
              />
            )}
          </main>
        </div>
        <output className="shrink-0 border-t px-4 py-1 font-mono text-[10px] text-muted-foreground">
          Mock state · view: {viewResumeId ?? "all"} · resume: {resume.id} ·
          version: {version.id} · job: {openEntry?.job.id ?? "none"} · stage:{" "}
          {openEntry?.triage.stage ?? "inbox"} · checked: {view.checked.size} ·
          shared triage · no persistence
        </output>
      </div>
      <Toaster position="bottom-left" />
    </TooltipProvider>
  )
}
