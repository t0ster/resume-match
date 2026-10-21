import { useRef, useState } from "react"
import { cn } from "cn"
import { Toaster } from "#components/ui/sonner"
import { TooltipProvider } from "#components/ui/tooltip"
import { folderEmptyMessage, folderTitle } from "./model/folders"
import { useTriageActions } from "./state/use-triage-actions"
import { useTriageStore } from "./state/use-triage-store"
import { useTriageView } from "./state/use-triage-view"
import {
  sampleJobListEntries,
  sampleLabels,
  sampleResumeBuckets,
} from "./state/sample-data"
import { JobDetail } from "./ui/job-detail/job-detail"
import { NoJobOpen } from "./ui/job-detail/no-job-open"
import { JobList } from "./ui/job-list/job-list"
import { useShortcuts } from "./ui/shortcuts/use-shortcuts"
import { FolderPicker } from "./ui/sidebar/folder-picker"
import { ResumeBucketPicker } from "./ui/sidebar/resume-bucket-picker"
import { TriageSidebar } from "./ui/sidebar/triage-sidebar"
import { TriageHeader } from "./ui/triage-header"

/**
 * Gmail-like triage of matched jobs for one of the user's resume buckets: folders by triage state,
 * a job list and a reading pane. Runs on in-memory sample data.
 */
export function DevTriagePage() {
  const store = useTriageStore({
    entries: sampleJobListEntries,
    labels: sampleLabels,
    buckets: sampleResumeBuckets,
  })
  const view = useTriageView(store)
  const actions = useTriageActions(store, view)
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

  return (
    <TooltipProvider delay={400}>
      <div className="flex h-dvh flex-col bg-sidebar text-foreground">
        <TriageHeader
          query={view.query}
          onQueryChange={view.setQuery}
          searchRef={searchRef}
          helpOpen={helpOpen}
          onHelpOpenChange={setHelpOpen}
        />

        {/* Without the sidebar, resume and folder are chosen here. */}
        <div className="flex gap-2 px-3 pb-2 lg:hidden">
          <ResumeBucketPicker
            buckets={store.buckets}
            bucketId={view.bucketId}
            onChange={view.selectBucket}
            className="h-9 flex-1"
          />
          <FolderPicker
            folder={view.folder}
            labels={store.labels}
            onChange={view.selectFolder}
          />
        </div>

        <div className="flex min-h-0 flex-1">
          <TriageSidebar
            className="hidden w-64 shrink-0 lg:flex"
            buckets={store.buckets}
            bucketId={view.bucketId}
            onBucketChange={view.selectBucket}
            labels={store.labels}
            folder={view.folder}
            onFolderChange={view.selectFolder}
            countOf={view.countOf}
            onCreateLabel={actions.createLabel}
          />

          <main className="flex min-w-0 flex-1 overflow-hidden bg-background lg:mr-3 lg:mb-3 lg:shadow-[0_0_0_1px_var(--border)]">
            {/* Below md, the list and the open job take turns. */}
            <JobList
              className={cn(
                "w-full md:w-[22rem] md:shrink-0 md:border-r xl:w-[27rem]",
                openEntry && "hidden md:flex"
              )}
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
            />
            {openEntry && view.bucket && actions.single ? (
              <JobDetail
                className="min-w-0 flex-1"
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
              />
            ) : (
              <NoJobOpen
                bucketTitle={view.bucket?.title}
                className="hidden md:flex"
              />
            )}
          </main>
        </div>
      </div>
      <Toaster position="bottom-left" />
    </TooltipProvider>
  )
}
