import { useEffect, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, getRouteApi } from "@tanstack/react-router"
import {
  CircleAlert,
  FileClock,
  FileX,
  FileQuestion,
  FileUser,
  Inbox,
  LoaderCircle,
} from "lucide-react"
import { cn } from "cn"
import { Button, buttonVariants } from "#components/ui/button"
import { TooltipProvider } from "#components/ui/tooltip"
import { Toaster } from "#components/ui/sonner"
import {
  jobActionMutationKey,
  resumesQueryOptions,
  labelsQueryOptions,
} from "#pages/app/api/app.queries.ts"
import { folderEmptyMessage, folderTitle, inFolder } from "./model/folders"
import type { Folder } from "./model/folders"
import { resumeFailedMessage } from "./model/resume-status"
import { bestResumeId, scopeResumeId, selectScope } from "./model/resume-scope"
import type { ResumeScope } from "./model/resume-scope"
import type { JobListItem, ResumePickerItem } from "./model/types"
import type { JobListState, ReadFailure } from "./state/use-job-list"
import { useJobListView, visibleIn } from "./state/use-job-list-view"
import { useJobActions } from "./state/use-job-actions"
import type { JobActions } from "./state/use-job-actions"
import type { SortOrder } from "./state/use-job-list-view"
import { AppHeader } from "./ui/app-header"
import { EntryDetail } from "./ui/job-detail/entry-detail"
import { NoJobOpen } from "./ui/job-detail/no-job-open"
import { JobList } from "./ui/job-list/job-list"
import { useShortcuts } from "./ui/shortcuts/use-shortcuts"
import { AppSidebar } from "./ui/sidebar/app-sidebar"
import { FolderPicker } from "./ui/sidebar/folder-picker"
import { ResumePicker } from "./ui/sidebar/resume-picker"
import { RefreshFailure } from "./ui/refresh-failure"
import { StatusMessage } from "./ui/status-message"
import { LabelCatalog } from "./state/label-catalog"
import { CreateLabel } from "./ui/sidebar/create-label"

const route = getRouteApi("/")

/**
 * Gmail-like triage of the user's job list: resume scopes, folders by triage state, the job list
 * and a reading pane. `?resume=` selects the resume scope (absent: all resumes) and `?job=` is
 * the open job (a job-list click pushes a history entry; other changes replace it); folder, sort
 * and the open job (when in scope) survive scope switches. Triage is shared by every resume.
 */
export function AppPage(): React.JSX.Element {
  return (
    <>
      <AppContent />
      <Toaster position="bottom-left" closeButton />
    </>
  )
}

function AppContent() {
  const { resume: requestedId, job: openJobId } = route.useSearch()
  const navigate = route.useNavigate()
  const resumes = useQuery(resumesQueryOptions)
  const [folder, setFolder] = useState<Folder>({ kind: "inbox" })
  const [sort, setSort] = useState<SortOrder>("newest")

  if (!resumes.data)
    return (
      <main className="flex h-dvh bg-background">
        {resumes.isError ? (
          <StatusMessage
            alert
            icon={<CircleAlert aria-hidden="true" />}
            title="Resumes could not be loaded"
            description={resumes.error.message}
            action={
              <Button variant="outline" onClick={() => void resumes.refetch()}>
                Try again
              </Button>
            }
          />
        ) : (
          <StatusMessage
            icon={<LoaderCircle aria-hidden="true" className="animate-spin" />}
            title="Loading resumes…"
            description="Your resumes and their job lists appear here."
          />
        )}
      </main>
    )

  const scope = selectScope(resumes.data, requestedId)
  return (
    // Remounts per scope, so search and checks never carry over; the open job stays if in scope.
    <ScopedJobList
      key={JSON.stringify([scope.kind, scopeResumeId(scope)])}
      resumes={resumes.data}
      resumesRefreshFailure={
        resumes.isError
          ? {
              message: resumes.error.message,
              retry: () => void resumes.refetch(),
            }
          : undefined
      }
      scope={scope}
      onScopeChange={(resumeId) =>
        void navigate({
          search: (prev) => ({ ...prev, resume: resumeId }),
        })
      }
      folder={folder}
      onFolderChange={setFolder}
      sort={sort}
      onSortChange={setSort}
      openJobId={openJobId}
      onOpenJobIdChange={(jobId, push) =>
        void navigate({
          search: (prev) => ({ ...prev, job: jobId }),
          replace: !push,
        })
      }
    />
  )
}

function ScopedJobList({
  resumes,
  resumesRefreshFailure,
  scope,
  onScopeChange,
  folder,
  onFolderChange,
  sort,
  onSortChange,
  openJobId,
  onOpenJobIdChange,
}: {
  resumes: ReadonlyArray<ResumePickerItem>
  /** Reading the resume listing again failed; `resumes` is from before. */
  resumesRefreshFailure: ReadFailure | undefined
  scope: ResumeScope
  /** Undefined: all resumes. */
  onScopeChange: (resumeId: string | undefined) => void
  folder: Folder
  onFolderChange: (folder: Folder) => void
  sort: SortOrder
  onSortChange: (sort: SortOrder) => void
  openJobId: string | undefined
  onOpenJobIdChange: (jobId: string | undefined, push?: boolean) => void
}) {
  const labels = useQuery(labelsQueryOptions)
  const [inspectedResumeId, setInspectedResumeId] = useState<string>()
  const view = useJobListView({
    scope,
    resumes,
    folder,
    sort,
    openJobId,
    inspectedResumeId,
    setOpenJobId: onOpenJobIdChange,
  })
  const [helpOpen, setHelpOpen] = useState(false)
  const client = useQueryClient()
  const searchRef = useRef<HTMLInputElement>(null)
  const { openItem, openIndex, visible, list: jobList } = view
  const ready = jobList.kind === "ready" ? jobList : undefined
  const resumeId = scopeResumeId(scope)
  /** Set while `j` waits for the next page, so repeats never skip or repeat a step. */
  const stepping = useRef(false)
  const actions = useJobActions()
  /** The latest folder and navigation count; continuations after an await run only if neither changed. */
  const labelNavigation = useRef<{
    folder: Folder
    navigation: number
  } | null>(null)
  useEffect(() => {
    labelNavigation.current = { folder, navigation: view.navigation }
    return () => {
      labelNavigation.current = null
    }
  })
  // Synchronous guard also catches two shortcut events before React rerenders disabled controls.
  const writing = () =>
    client.isMutating({ mutationKey: jobActionMutationKey }) > 0
  /** Opens a job inspecting this resume's match, or the best one in the scope. */
  const open = (
    item: JobListItem | undefined,
    { inspect, push }: { inspect?: string; push?: boolean } = {}
  ) => {
    view.setOpenJobId(item?.id, push)
    setInspectedResumeId(inspect ?? (item && bestResumeId(item, scope)))
    if (item && !item.seen) actions.setSeen([item.id], true)
  }
  /** The visible rows once the next page is read; undefined when it was not read. */
  const loadMore = async () => {
    if (!ready || stepping.current) return undefined
    stepping.current = true
    try {
      const rows = await ready.loadMore()
      return rows && !writing() ? visibleIn(rows, folder) : undefined
    } finally {
      stepping.current = false
    }
  }
  /** False once the folder or navigation changed since `started`, e.g. Escape while a page loads. */
  const unchanged = (started: { folder: Folder; navigation: number }) => {
    const current = labelNavigation.current
    return (
      current !== null &&
      current.folder === started.folder &&
      current.navigation === started.navigation
    )
  }
  const step = async (delta: 1 | -1) => {
    if (writing() || stepping.current) return
    let rows = visible
    const index =
      openIndex === -1 ? (delta === 1 ? 0 : rows.length - 1) : openIndex + delta
    // `j` past the last loaded row reads the next page, then opens its first row.
    if (index >= rows.length && ready?.hasNextPage) {
      const started = { folder, navigation: view.navigation }
      const loaded = await loadMore()
      if (!loaded || !unchanged(started)) return
      rows = loaded
    }
    if (index >= 0 && rows[index]) open(rows[index])
  }
  /** Saves at once; the open job's successor is chosen among loaded rows. */
  const act = (
    ids: string[],
    save: () => void,
    preview: (item: JobListItem) => JobListItem
  ) => {
    if (writing() || ids.length === 0 || ids.length > 500) return
    const targets = new Set(ids)
    const leavesFolder = (item: JobListItem) =>
      targets.has(item.id) && !inFolder(preview(item), folder)
    const rows = visible
    const leaving = new Set<string>(
      [...rows, ...(openItem ? [openItem] : [])]
        .filter(leavesFolder)
        .map((item) => item.id)
    )
    save()
    view.setChecked(new Set([...view.checked].filter((id) => !leaving.has(id))))
    if (openItem && leaving.has(openItem.id)) {
      const remaining = rows.filter(
        (item) => item.id === openItem.id || !targets.has(item.id)
      )
      const index = remaining.findIndex((item) => item.id === openItem.id)
      const next =
        index === -1
          ? undefined
          : (remaining.at(index + 1) ??
            (index > 0 ? remaining.at(index - 1) : undefined))
      // The next job is outside the action's target set; its automatic seen write is independent.
      open(next)
    }
  }
  const controls: Omit<JobActions, "pending"> = {
    setLabel: async (ids, labelId, present) => {
      if (writing() || ids.length === 0 || ids.length > 500) return
      try {
        await actions.setLabel(ids, labelId, present)
        if (!unchanged({ folder, navigation: view.navigation })) return
        // Keep checks and the open job on failure; advance only after persistence confirms.
        act(
          ids,
          () => {},
          (item) => ({
            ...item,
            labelIds: present
              ? [...new Set([...item.labelIds, labelId])]
              : item.labelIds.filter((id) => id !== labelId),
          })
        )
      } catch {
        // The shared mutation restores cached fields and reports/refetches uncertain saves.
      }
    },
    setSeen: (ids, seen) =>
      act(
        ids,
        () => actions.setSeen(ids, seen),
        (item) => ({ ...item, seen })
      ),
    setStage: (ids, stage) =>
      act(
        ids,
        () => actions.setStage(ids, stage),
        (item) => ({
          ...item,
          stage,
          archived: false,
        })
      ),
    setStarred: (ids, starred) =>
      act(
        ids,
        () => actions.setStarred(ids, starred),
        (item) => ({ ...item, starred })
      ),
    setArchived: (ids, archived) =>
      act(
        ids,
        () => actions.setArchived(ids, archived),
        (item) => ({ ...item, archived })
      ),
    setTrashed: (ids, trashed) =>
      act(
        ids,
        () => actions.setTrashed(ids, trashed),
        (item) => ({ ...item, trashed })
      ),
    // Offered only in the Trash folder: deleted jobs leave it like restored ones.
    deleteForever: (ids) =>
      act(
        ids,
        () => actions.deleteForever(ids),
        (item) => ({ ...item, trashed: false })
      ),
    emptyTrash: () => {
      if (writing()) return
      actions.emptyTrash()
      view.setChecked(new Set())
      if (openItem?.trashed) open(undefined)
    },
  }
  const markOpenUnseen = () => {
    if (!openItem || writing()) return
    controls.setSeen([openItem.id], false)
    view.setOpenJobId(undefined)
  }

  const selectFolder = (next: Folder) => {
    onFolderChange(next)
    view.reset()
  }

  useShortcuts({
    j: () => void step(1),
    k: () => void step(-1),
    x: view.toggleOpenChecked,
    s: () => openItem && controls.setStarred([openItem.id], !openItem.starred),
    e: () =>
      openItem && controls.setArchived([openItem.id], !openItem.archived),
    h: () => openItem && controls.setTrashed([openItem.id], !openItem.trashed),
    u: markOpenUnseen,
    a: () => openItem && controls.setStage([openItem.id], "applied"),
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
    <LabelCatalog value={labels.data}>
      <TooltipProvider delay={400}>
        <div className="flex h-dvh flex-col bg-sidebar text-foreground">
          <AppHeader
            query={view.query}
            onQueryChange={view.setQuery}
            searchRef={searchRef}
            searchDisabled={!ready}
            helpOpen={helpOpen}
            onHelpOpenChange={setHelpOpen}
          />

          {/* Without the sidebar, resume and folder are chosen here. */}
          <div className="flex gap-2 px-3 pb-2 lg:hidden">
            <ResumePicker
              resumes={resumes}
              resumeId={resumeId}
              unavailable={scope.kind === "unavailable"}
              onChange={onScopeChange}
              className="h-9 flex-1"
            />
            <FolderPicker folder={folder} onChange={selectFolder} />
            <CreateLabel />
          </div>

          {labels.isError && !labels.data && (
            <div
              role="alert"
              className="flex items-center gap-2 px-5 py-2 text-sm text-destructive"
            >
              <span>Labels could not be loaded. {labels.error.message}</span>
              <Button
                variant="outline"
                size="xs"
                onClick={() => void labels.refetch()}
              >
                Try again
              </Button>
            </div>
          )}
          {labels.isError && labels.data && (
            <RefreshFailure
              what="labels"
              failure={{
                message: labels.error.message,
                retry: () => void labels.refetch(),
              }}
            />
          )}
          {resumesRefreshFailure && (
            <RefreshFailure
              what="resume listing"
              failure={resumesRefreshFailure}
            />
          )}
          {ready?.refreshFailure && (
            <RefreshFailure what="job list" failure={ready.refreshFailure} />
          )}

          <div className="flex min-h-0 flex-1">
            <AppSidebar
              className="hidden w-64 shrink-0 lg:flex"
              resumes={resumes}
              resumeId={resumeId}
              onResumeChange={onScopeChange}
              countOfResume={ready ? view.countOfResume : undefined}
              folder={folder}
              onFolderChange={selectFolder}
              countOf={
                ready && scope.kind !== "unavailable" ? view.countOf : undefined
              }
            />

            <main className="flex min-w-0 flex-1 overflow-hidden bg-background lg:mr-3 lg:mb-3 lg:shadow-[0_0_0_1px_var(--border)]">
              {!ready || view.countOfResume(resumeId) === 0 ? (
                <JobListStatus
                  state={
                    jobList.kind === "ready"
                      ? { kind: "empty", scope, resumes }
                      : jobList
                  }
                />
              ) : (
                <>
                  {/* Below md, the list and the open job take turns. */}
                  <JobList
                    className={cn(
                      "w-full md:w-[22rem] md:shrink-0 md:border-r xl:w-[27rem]",
                      openItem && "hidden md:flex"
                    )}
                    title={folderTitle(folder, labels.data)}
                    items={visible}
                    total={ready.total}
                    hasNextPage={ready.hasNextPage}
                    loadingMore={ready.loadingMore}
                    loadMoreFailure={ready.loadMoreFailure}
                    onLoadMore={() => void loadMore()}
                    onRefresh={ready.refresh}
                    scope={scope}
                    resumes={resumes}
                    openJobId={view.openJobId}
                    onOpen={(id, inspect) => {
                      if (!writing())
                        open(
                          visible.find((item) => item.id === id),
                          { inspect, push: true }
                        )
                    }}
                    actions={controls}
                    writing={actions.pending}
                    onToggleStar={(item) =>
                      controls.setStarred([item.id], !item.starred)
                    }
                    checked={view.checked}
                    onCheckedChange={view.setChecked}
                    sort={sort}
                    onSortChange={onSortChange}
                    emptyMessage={folderEmptyMessage(folder, view.query)}
                    showStage={
                      folder.kind !== "stage" && folder.kind !== "inbox"
                    }
                    trashCount={
                      folder.kind === "trash"
                        ? ready.counts.trashAll
                        : undefined
                    }
                  />
                  {openItem ? (
                    <EntryDetail
                      resumes={resumes}
                      inspectedResumeId={
                        openItem.matches.some(
                          (match) => match.resumeId === inspectedResumeId
                        )
                          ? inspectedResumeId
                          : bestResumeId(openItem, scope)
                      }
                      onInspectedResumeChange={setInspectedResumeId}
                      key={openItem.id}
                      className="min-w-0 flex-1"
                      item={openItem}
                      inTrash={folder.kind === "trash"}
                      actions={controls}
                      writing={actions.pending}
                      onMarkUnseen={markOpenUnseen}
                      position={
                        openIndex === -1
                          ? undefined
                          : { index: openIndex, total: ready.total }
                      }
                      onPrevious={
                        !actions.pending && openIndex > 0
                          ? () => void step(-1)
                          : undefined
                      }
                      onNext={
                        !actions.pending &&
                        openIndex !== -1 &&
                        (openIndex < visible.length - 1 || ready.hasNextPage)
                          ? () => void step(1)
                          : undefined
                      }
                      onClose={() => view.setOpenJobId(undefined)}
                    />
                  ) : (
                    <NoJobOpen className="hidden md:flex" />
                  )}
                </>
              )}
            </main>
          </div>
        </div>
      </TooltipProvider>
    </LabelCatalog>
  )
}

/** Why the job list is not shown: loading, failed, or nothing in the scope. */
function JobListStatus({
  state,
}: {
  state:
    | Exclude<JobListState, { kind: "ready" }>
    | {
        kind: "empty"
        scope: ResumeScope
        resumes: ReadonlyArray<ResumePickerItem>
      }
}) {
  switch (state.kind) {
    case "loading":
      return (
        <StatusMessage
          icon={<LoaderCircle aria-hidden="true" className="animate-spin" />}
          title="Loading job list…"
          description="Reading your jobs and their matches."
        />
      )
    case "failed":
      return (
        <StatusMessage
          alert
          icon={<CircleAlert aria-hidden="true" />}
          title="Job list could not be loaded"
          description={state.message}
          action={
            <Button variant="outline" onClick={state.retry}>
              Try again
            </Button>
          }
        />
      )
    case "empty": {
      const { scope } = state
      if (scope.kind === "unavailable")
        return (
          <StatusMessage
            icon={<FileQuestion aria-hidden="true" />}
            title="Resume unavailable"
            description="This resume does not exist or was removed. Choose another resume."
          />
        )
      if (scope.kind === "resume")
        return scope.resume.status === "processing" ? (
          <StatusMessage
            icon={<FileClock aria-hidden="true" />}
            title="Resume is still processing"
            description="Its matches appear once the resume is ready."
          />
        ) : scope.resume.status === "failed" ? (
          <StatusMessage
            icon={<FileX aria-hidden="true" />}
            title="Resume could not be processed"
            description={resumeFailedMessage}
          />
        ) : (
          <StatusMessage
            icon={<Inbox aria-hidden="true" />}
            title="No matches for this resume yet"
            description="Jobs in your job list appear here once they are matched against this resume."
          />
        )
      return state.resumes.length === 0 ? (
        <StatusMessage
          icon={<FileUser aria-hidden="true" />}
          title="No resumes yet"
          description="Add a resume to see the jobs matched against it."
          action={
            <Link to="/dev-profile" className={buttonVariants()}>
              Add a resume
            </Link>
          }
        />
      ) : (
        <StatusMessage
          icon={<Inbox aria-hidden="true" />}
          title="No jobs yet"
          description="Imported jobs appear here once they are prepared."
        />
      )
    }
  }
}
