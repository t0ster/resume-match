import { useRef, useState } from "react"
import { BriefcaseBusiness, MousePointerClick, Search, X } from "lucide-react"
import { toast } from "sonner"
import { cn } from "cn"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#components/ui/input-group"
import { Kbd } from "#components/ui/kbd"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { Toaster } from "#components/ui/sonner"
import { TooltipProvider } from "#components/ui/tooltip"
import { JobDetail } from "./job-detail"
import { JobList } from "./job-list"
import type { SortOrder } from "./job-list"
import { fitScore, inFolder, stageLabels, stages } from "./model"
import type { Fit, Folder, Label, Stage } from "./model"
import { ShortcutsHelp, useShortcuts } from "./shortcuts"
import { ResumePicker, TriageSidebar } from "./triage-sidebar"
import { fitChanges, useTriageStore } from "./use-triage"
import type { FitChange, TriageRow } from "./use-triage"

function folderTitle(folder: Folder, labels: Array<Label>): string {
  switch (folder.kind) {
    case "inbox":
      return "Inbox"
    case "starred":
      return "Starred"
    case "all":
      return "All jobs"
    case "hidden":
      return "Hidden"
    case "stage":
      return stageLabels[folder.stage]
    case "label":
      return (
        labels.find((label) => label.id === folder.labelId)?.name ?? "Label"
      )
  }
}

function emptyMessage(folder: Folder, query: string) {
  if (query)
    return {
      title: "No matching jobs",
      description: `Nothing here matches “${query}”. Try a company or job title.`,
    }
  switch (folder.kind) {
    case "inbox":
      return {
        title: "Inbox zero",
        description:
          "Every job is triaged. New matches land here as jobs are screened.",
      }
    case "hidden":
      return {
        title: "Nothing hidden",
        description: "Jobs you hide stay here and never return to the inbox.",
      }
    case "starred":
      return {
        title: "No starred jobs",
        description: "Star jobs to find them quickly.",
      }
    default:
      return {
        title: "No jobs here",
        description: "Move jobs here from the inbox.",
      }
  }
}

function matchesQuery({ job }: TriageRow, query: string) {
  const needle = query.trim().toLowerCase()
  return (
    !needle ||
    job.title.toLowerCase().includes(needle) ||
    job.company.toLowerCase().includes(needle)
  )
}

const encodeFolder = (folder: Folder) =>
  folder.kind === "stage"
    ? `stage:${folder.stage}`
    : folder.kind === "label"
      ? `label:${folder.labelId}`
      : folder.kind

function decodeFolder(value: string): Folder {
  const separator = value.indexOf(":")
  const kind = separator === -1 ? value : value.slice(0, separator)
  const arg = value.slice(separator + 1)
  if (kind === "stage") return { kind: "stage", stage: arg as Stage }
  if (kind === "label") return { kind: "label", labelId: arg }
  return { kind: kind as "inbox" | "starred" | "all" | "hidden" }
}

/**
 * Gmail-like triage of screened jobs for one of the user's resumes: folders by triage state,
 * a job list and a reading pane. Runs on in-memory sample data.
 */
export function HandjobPage() {
  const store = useTriageStore()
  const [resumeId, setResumeId] = useState(store.resumes[0]?.id ?? "")
  const [folder, setFolder] = useState<Folder>({ kind: "inbox" })
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState<SortOrder>("newest")
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [openJobId, setOpenJobId] = useState<string>()
  const [helpOpen, setHelpOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  const resume = store.resumes.find((item) => item.id === resumeId)
  const rows = store.rowsOf(resumeId)
  const visible = rows
    .filter((row) => inFolder(row.fit, folder) && matchesQuery(row, query))
    .sort((a, b) =>
      sort === "best-fit"
        ? fitScore(b.job, b.fit) - fitScore(a.job, a.fit)
        : b.job.datePosted.localeCompare(a.job.datePosted)
    )

  const openRow = rows.find((row) => row.job.id === openJobId)
  const openIndex = visible.findIndex((row) => row.job.id === openJobId)

  const countOf = (target: Folder) => {
    const inTarget = rows.filter((row) => inFolder(row.fit, target))
    return {
      total: inTarget.length,
      unseen: inTarget.filter((row) => !row.fit.seenAt).length,
    }
  }

  const resetView = () => {
    setChecked(new Set())
    setOpenJobId(undefined)
  }

  const open = (jobId: string | undefined) => {
    setOpenJobId(jobId)
    const row = rows.find((item) => item.job.id === jobId)
    if (jobId && row && !row.fit.seenAt)
      store.change(resumeId, [jobId], fitChanges.seen(true))
  }

  /**
   * Applies a change and offers undo. When the open job leaves the folder, opens the next one
   * still in it, like Gmail's auto-advance.
   */
  const act = (jobIds: Array<string>, apply: FitChange, message?: string) => {
    const now = new Date().toISOString()
    const leaving = (fit: Fit) => !inFolder(apply(fit, now), folder)
    if (openRow && jobIds.includes(openRow.job.id) && leaving(openRow.fit)) {
      const remaining = visible.filter(
        (row) => row.job.id === openRow.job.id || !jobIds.includes(row.job.id)
      )
      const index = remaining.findIndex((row) => row.job.id === openRow.job.id)
      open(
        (
          remaining.at(index + 1) ??
          (index > 0 ? remaining.at(index - 1) : undefined)
        )?.job.id
      )
    }
    if (jobIds.some((id) => checked.has(id))) {
      const leavingIds = new Set(
        rows
          .filter((row) => jobIds.includes(row.job.id) && leaving(row.fit))
          .map((row) => row.job.id)
      )
      if (leavingIds.size)
        setChecked(new Set([...checked].filter((id) => !leavingIds.has(id))))
    }
    const previous = store.change(resumeId, jobIds, apply)
    if (message)
      toast(message, {
        action: { label: "Undo", onClick: () => store.restore(previous) },
      })
  }

  const count = (ids: Array<string>) =>
    ids.length === 1 ? "Job" : `${ids.length} jobs`
  const stageMessage = (ids: Array<string>, stage: Stage | null) =>
    `${count(ids)} moved to ${stage ? stageLabels[stage] : "Inbox"}`

  const actionsFor = (ids: Array<string>) => ({
    setStage: (stage: Stage | null) =>
      act(ids, fitChanges.stage(stage), stageMessage(ids, stage)),
    toggleLabel: (labelId: string, on: boolean) => {
      const name = store.labels.find((label) => label.id === labelId)?.name
      act(
        ids,
        fitChanges.label(labelId, on),
        `${on ? "Added" : "Removed"} “${name}”`
      )
    },
    setStarred: (starred: boolean) => act(ids, fitChanges.starred(starred)),
    setHidden: (hidden: boolean) =>
      act(
        ids,
        fitChanges.hidden(hidden),
        `${count(ids)} ${hidden ? "hidden" : "restored"}`
      ),
    setSeen: (seen: boolean) => act(ids, fitChanges.seen(seen)),
  })

  const checkedIds = visible
    .filter((row) => checked.has(row.job.id))
    .map((row) => row.job.id)
  const bulk = actionsFor(checkedIds)
  const single = openRow ? actionsFor([openRow.job.id]) : undefined

  const step = (delta: 1 | -1) => {
    if (visible.length === 0) return
    const next =
      openIndex === -1
        ? delta === 1
          ? 0
          : visible.length - 1
        : openIndex + delta
    const row = next >= 0 ? visible.at(next) : undefined
    if (row) open(row.job.id)
  }

  const markUnseenAndClose = () => {
    if (!openRow) return
    store.change(resumeId, [openRow.job.id], fitChanges.seen(false))
    setOpenJobId(undefined)
  }

  useShortcuts({
    j: () => step(1),
    k: () => step(-1),
    x: () => {
      if (!openRow) return
      const next = new Set(checked)
      if (next.has(openRow.job.id)) next.delete(openRow.job.id)
      else next.add(openRow.job.id)
      setChecked(next)
    },
    s: () => openRow && single?.setStarred(!openRow.fit.starredAt),
    h: () => openRow && single?.setHidden(!openRow.fit.hiddenAt),
    u: markUnseenAndClose,
    a: () => single?.setStage("applied"),
    "/": () => searchRef.current?.focus(),
    Escape: () => {
      if (helpOpen) setHelpOpen(false)
      else if (document.activeElement === searchRef.current)
        searchRef.current?.blur()
      else if (checked.size) setChecked(new Set())
      else setOpenJobId(undefined)
    },
    "?": () => setHelpOpen((current) => !current),
  })

  const changeFolder = (next: Folder) => {
    setFolder(next)
    resetView()
  }

  const title = folderTitle(folder, store.labels)

  return (
    <TooltipProvider delay={400}>
      <div className="flex h-dvh flex-col bg-sidebar text-foreground">
        <header className="flex h-14 shrink-0 items-center gap-3 px-4 lg:gap-0">
          <div className="flex shrink-0 items-center gap-2.5 lg:w-60">
            <span className="flex size-8 items-center justify-center bg-foreground text-background">
              <BriefcaseBusiness aria-hidden="true" className="size-4" />
            </span>
            <span className="hidden text-sm font-semibold tracking-tight sm:inline">
              Job triage
            </span>
          </div>
          <form
            role="search"
            className="max-w-2xl flex-1"
            onSubmit={(event) => event.preventDefault()}
          >
            <InputGroup className="h-10">
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                ref={searchRef}
                type="search"
                // The clear button below replaces the browser's own.
                className="[&::-webkit-search-cancel-button]:appearance-none"
                aria-label="Search jobs"
                placeholder="Search company or title"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setChecked(new Set())
                }}
              />
              <InputGroupAddon align="inline-end">
                {query ? (
                  <InputGroupButton
                    size="icon-xs"
                    aria-label="Clear search"
                    onClick={() => {
                      setQuery("")
                      searchRef.current?.focus()
                    }}
                  >
                    <X aria-hidden="true" />
                  </InputGroupButton>
                ) : (
                  <Kbd className="hidden sm:inline-flex">/</Kbd>
                )}
              </InputGroupAddon>
            </InputGroup>
          </form>
          <div className="ml-auto flex items-center">
            <ShortcutsHelp open={helpOpen} onOpenChange={setHelpOpen} />
          </div>
        </header>

        <div className="flex gap-2 px-3 pb-2 lg:hidden">
          <ResumePicker
            resumes={store.resumes}
            resumeId={resumeId}
            onChange={(id) => {
              setResumeId(id)
              resetView()
            }}
            className="h-9 flex-1"
          />
          <FolderPicker
            folder={folder}
            labels={store.labels}
            onChange={changeFolder}
          />
        </div>

        <div className="flex min-h-0 flex-1">
          <TriageSidebar
            className="hidden w-64 shrink-0 lg:flex"
            resumes={store.resumes}
            resumeId={resumeId}
            onResumeChange={(id) => {
              setResumeId(id)
              resetView()
            }}
            labels={store.labels}
            folder={folder}
            onFolderChange={changeFolder}
            countOf={countOf}
            onCreateLabel={(name, color) => {
              const label = store.createLabel(name, color)
              toast(`Label “${label.name}” created`)
            }}
          />

          <main className="flex min-w-0 flex-1 overflow-hidden bg-background lg:mr-3 lg:mb-3 lg:shadow-[0_0_0_1px_var(--border)]">
            <JobList
              className={cn(
                "w-full md:w-[22rem] md:shrink-0 md:border-r xl:w-[27rem]",
                openRow && "hidden md:flex"
              )}
              title={title}
              rows={visible}
              labels={store.labels}
              openJobId={openJobId}
              onOpen={open}
              checked={checked}
              onCheckedChange={setChecked}
              sort={sort}
              onSortChange={setSort}
              onToggleStar={(jobId) => {
                const row = rows.find((item) => item.job.id === jobId)
                if (row) actionsFor([jobId]).setStarred(!row.fit.starredAt)
              }}
              bulk={bulk}
              emptyMessage={emptyMessage(folder, query)}
              showStage={folder.kind !== "stage" && folder.kind !== "inbox"}
            />
            {openRow && resume && single ? (
              <JobDetail
                className="min-w-0 flex-1"
                row={openRow}
                resume={resume}
                labels={store.labels}
                position={{
                  index: Math.max(openIndex, 0),
                  total: visible.length,
                }}
                onPrevious={openIndex > 0 ? () => step(-1) : undefined}
                onNext={
                  openIndex !== -1 && openIndex < visible.length - 1
                    ? () => step(1)
                    : undefined
                }
                onClose={() => setOpenJobId(undefined)}
                actions={{
                  setStage: single.setStage,
                  toggleLabel: single.toggleLabel,
                  toggleStar: () => single.setStarred(!openRow.fit.starredAt),
                  toggleHidden: () => single.setHidden(!openRow.fit.hiddenAt),
                  markUnseen: markUnseenAndClose,
                  saveNote: (note) =>
                    store.change(
                      resumeId,
                      [openRow.job.id],
                      fitChanges.note(note)
                    ),
                }}
              />
            ) : (
              <Empty className="hidden flex-1 md:flex">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <MousePointerClick aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>No job open</EmptyTitle>
                  <EmptyDescription>
                    Pick a job to see how{" "}
                    {resume ? `“${resume.title}”` : "your resume"} fits it,
                    criterion by criterion. Press <Kbd>j</Kbd> to open the first
                    one.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </main>
        </div>
      </div>
      <Toaster position="bottom-left" />
    </TooltipProvider>
  )
}

/** Folder choice on screens without the sidebar. */
function FolderPicker({
  folder,
  labels,
  onChange,
}: {
  folder: Folder
  labels: Array<Label>
  onChange: (folder: Folder) => void
}) {
  const base: Array<{ value: string; label: string }> = [
    { value: "inbox", label: "Inbox" },
    { value: "starred", label: "Starred" },
    { value: "all", label: "All jobs" },
    { value: "hidden", label: "Hidden" },
  ]
  const stageItems = stages.map((stage) => ({
    value: `stage:${stage}`,
    label: stageLabels[stage],
  }))
  const labelItems = labels.map((label) => ({
    value: `label:${label.id}`,
    label: label.name,
  }))
  return (
    <Select
      items={[...base, ...stageItems, ...labelItems]}
      value={encodeFolder(folder)}
      onValueChange={(value) => value && onChange(decodeFolder(value))}
    >
      <SelectTrigger aria-label="Folder" className="h-9 flex-1">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {base.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>Pipeline</SelectLabel>
          {stageItems.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
        {labelItems.length > 0 && (
          <SelectGroup>
            <SelectLabel>Labels</SelectLabel>
            {labelItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  )
}
