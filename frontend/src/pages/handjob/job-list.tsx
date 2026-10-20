import { useEffect, useRef } from "react"
import {
  ArrowDownUp,
  EyeOff,
  Eye,
  FolderInput,
  Mail,
  MailOpen,
  SearchX,
  Star,
  Tag,
  WifiOff,
} from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { Checkbox } from "#components/ui/checkbox"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import { FitMeter, LabelChip } from "./fit-parts"
import { LabelMenu, StageMenu } from "./triage-menus"
import {
  locationTypeLabels,
  salaryLabel,
  shortDate,
  stageLabels,
  summarizeFit,
} from "./model"
import type { Label, Stage } from "./model"
import type { TriageRow } from "./use-triage"

export type SortOrder = "newest" | "best-fit"

const sortItems = [
  { value: "newest", label: "Newest" },
  { value: "best-fit", label: "Best fit" },
]

/** Bulk actions over the checked jobs. */
export interface BulkActions {
  setStage: (stage: Stage | null) => void
  toggleLabel: (labelId: string, on: boolean) => void
  setStarred: (starred: boolean) => void
  setHidden: (hidden: boolean) => void
  setSeen: (seen: boolean) => void
}

/** Toolbar and rows of the jobs in the current folder. */
export function JobList({
  title,
  rows,
  labels,
  openJobId,
  onOpen,
  checked,
  onCheckedChange,
  sort,
  onSortChange,
  onToggleStar,
  bulk,
  emptyMessage,
  showStage,
  className,
}: {
  title: string
  rows: Array<TriageRow>
  labels: Array<Label>
  openJobId: string | undefined
  onOpen: (jobId: string) => void
  checked: ReadonlySet<string>
  onCheckedChange: (checked: Set<string>) => void
  sort: SortOrder
  onSortChange: (sort: SortOrder) => void
  onToggleStar: (jobId: string) => void
  bulk: BulkActions
  emptyMessage: { title: string; description: string }
  /** Show each job's stage; off in folders that imply it. */
  showStage: boolean
  className?: string
}) {
  const now = new Date()
  const labelById = new Map(labels.map((label) => [label.id, label]))
  const checkedRows = rows.filter((row) => checked.has(row.job.id))
  const allChecked = rows.length > 0 && checkedRows.length === rows.length
  const someChecked = checkedRows.length > 0 && !allChecked

  // Keep the open job visible when moving with the keyboard.
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (!openJobId) return
    listRef.current
      ?.querySelector(`[data-job-id="${CSS.escape(openJobId)}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [openJobId])

  const commonStage = checkedRows.every(
    (row) => row.fit.stage === checkedRows[0]?.fit.stage
  )
    ? (checkedRows[0]?.fit.stage ?? null)
    : undefined
  const commonLabels = new Set(
    labels
      .filter((label) =>
        checkedRows.every((row) => row.fit.labelIds.includes(label.id))
      )
      .map((label) => label.id)
  )
  const allStarred = checkedRows.every((row) => row.fit.starredAt)
  const allHidden = checkedRows.every((row) => row.fit.hiddenAt)
  const allSeen = checkedRows.every((row) => row.fit.seenAt)

  return (
    <section
      aria-label={`${title} jobs`}
      className={cn("flex min-h-0 flex-col", className)}
    >
      <div className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
        <span className="flex size-9 items-center justify-center">
          <Checkbox
            aria-label={allChecked ? "Uncheck all jobs" : "Check all jobs"}
            checked={allChecked}
            indeterminate={someChecked}
            disabled={rows.length === 0}
            onCheckedChange={(on) =>
              onCheckedChange(
                on && !someChecked
                  ? new Set(rows.map((row) => row.job.id))
                  : new Set()
              )
            }
          />
        </span>
        {checkedRows.length > 0 ? (
          <div
            role="toolbar"
            aria-label="Checked jobs"
            className="flex items-center gap-0.5"
          >
            <StageMenu
              value={commonStage}
              onChange={bulk.setStage}
              trigger={
                <IconAction label="Move to">
                  <FolderInput />
                </IconAction>
              }
            />
            <LabelMenu
              labels={labels}
              appliedLabelIds={commonLabels}
              onToggle={bulk.toggleLabel}
              trigger={
                <IconAction label="Label">
                  <Tag />
                </IconAction>
              }
            />
            <IconAction
              label={allStarred ? "Unstar" : "Star"}
              onClick={() => bulk.setStarred(!allStarred)}
            >
              <Star
                className={cn(allStarred && "fill-amber-400 text-amber-500")}
              />
            </IconAction>
            <IconAction
              label={allHidden ? "Unhide" : "Hide"}
              onClick={() => bulk.setHidden(!allHidden)}
            >
              {allHidden ? <Eye /> : <EyeOff />}
            </IconAction>
            <IconAction
              label={allSeen ? "Mark as unread" : "Mark as read"}
              onClick={() => bulk.setSeen(!allSeen)}
            >
              {allSeen ? <Mail /> : <MailOpen />}
            </IconAction>
          </div>
        ) : null}
        <h1
          className={cn(
            "ml-1 truncate text-sm font-semibold",
            checkedRows.length > 0 && "sr-only"
          )}
        >
          {title}
        </h1>
        <div className="ml-auto flex items-center gap-3">
          <span
            aria-live="polite"
            className="hidden text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:inline"
          >
            {checkedRows.length > 0
              ? `${checkedRows.length} of ${rows.length} checked`
              : `${rows.length} ${rows.length === 1 ? "job" : "jobs"}`}
          </span>
          <Select
            items={sortItems}
            value={sort}
            onValueChange={(value) => value && onSortChange(value)}
          >
            <SelectTrigger
              size="sm"
              aria-label="Sort jobs"
              className="h-8 border-b-transparent text-xs"
            >
              <ArrowDownUp
                aria-hidden="true"
                className="text-muted-foreground"
              />
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              {sortItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {rows.length === 0 ? (
        <Empty className="m-auto p-8">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchX aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{emptyMessage.title}</EmptyTitle>
            <EmptyDescription>{emptyMessage.description}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul
          ref={listRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {rows.map(({ job, fit }) => {
            const open = job.id === openJobId
            const unseen = !fit.seenAt
            const isChecked = checked.has(job.id)
            const rowLabels = fit.labelIds.flatMap(
              (id) => labelById.get(id) ?? []
            )
            return (
              <li
                key={job.id}
                data-job-id={job.id}
                className={cn(
                  "group relative flex gap-1 border-b py-2.5 pr-4 pl-3 transition-colors hover:z-10 hover:shadow-[inset_1px_0_0_var(--border),inset_-1px_0_0_var(--border),0_1px_2px_0_rgb(0_0_0/0.08)]",
                  unseen ? "bg-background" : "bg-muted/40",
                  isChecked && "bg-sky-500/10",
                  open &&
                    "bg-sky-500/15 shadow-[inset_3px_0_0_var(--color-sky-600)]"
                )}
              >
                <div className="relative z-10 flex flex-col items-center">
                  <span className="flex size-9 items-center justify-center">
                    <Checkbox
                      aria-label={`Check ${job.title} at ${job.company}`}
                      checked={isChecked}
                      onCheckedChange={(on) => {
                        const next = new Set(checked)
                        if (on) next.add(job.id)
                        else next.delete(job.id)
                        onCheckedChange(next)
                      }}
                    />
                  </span>
                  <button
                    type="button"
                    aria-label={fit.starredAt ? "Unstar" : "Star"}
                    aria-pressed={fit.starredAt !== null}
                    onClick={() => onToggleStar(job.id)}
                    className="flex size-8 items-center justify-center text-muted-foreground/60 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    <Star
                      aria-hidden="true"
                      className={cn(
                        "size-4",
                        fit.starredAt && "fill-amber-400 text-amber-500"
                      )}
                    />
                  </button>
                </div>

                <div className="min-w-0 flex-1 pt-1.5">
                  <div className="flex items-baseline gap-3">
                    <button
                      type="button"
                      onClick={() => onOpen(job.id)}
                      aria-current={open ? "true" : undefined}
                      className="min-w-0 flex-1 truncate text-left text-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
                    >
                      {unseen && <span className="sr-only">Unread, </span>}
                      <span
                        className={cn(
                          unseen
                            ? "font-semibold text-foreground"
                            : "text-foreground/80"
                        )}
                      >
                        {job.company}
                      </span>
                    </button>
                    <time
                      dateTime={job.datePosted}
                      className={cn(
                        "shrink-0 text-xs tabular-nums",
                        unseen
                          ? "font-semibold text-foreground"
                          : "text-muted-foreground"
                      )}
                    >
                      {shortDate(job.datePosted, now)}
                    </time>
                  </div>
                  <p
                    className={cn(
                      "mt-0.5 truncate text-sm",
                      unseen
                        ? "font-medium text-foreground"
                        : "text-muted-foreground"
                    )}
                  >
                    {job.title}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                    <FitMeter summary={summarizeFit(job, fit)} />
                    {job.locationTypes.length > 0 && (
                      <span>
                        {job.locationTypes
                          .map((type) => locationTypeLabels[type])
                          .join(" · ")}
                      </span>
                    )}
                    {job.salary && (
                      <span className="tabular-nums">
                        {salaryLabel(job.salary)}
                      </span>
                    )}
                    {job.offline && (
                      <span className="inline-flex items-center gap-1 text-red-600">
                        <WifiOff aria-hidden="true" className="size-3" />
                        Closed
                      </span>
                    )}
                  </div>
                  {(rowLabels.length > 0 || (showStage && fit.stage)) && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {showStage && fit.stage && (
                        <span className="inline-flex h-5 items-center border px-1.5 text-[0.6875rem] font-medium text-foreground/80">
                          {stageLabels[fit.stage]}
                        </span>
                      )}
                      {rowLabels.map((label) => (
                        <LabelChip key={label.id} label={label} />
                      ))}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Icon-only toolbar button with a tooltip; also serves as a menu trigger. */
export function IconAction({
  label,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
            {children}
          </Button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
