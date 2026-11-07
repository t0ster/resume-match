import { DateTime } from "effect"
import { Star, WifiOff } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "cn"
import { Checkbox } from "#components/ui/checkbox"
import { locationTypeLabels, stageLabels } from "../../model/display"
import { summarizeMatch } from "../../model/match-summary"
import { salaryLabel, shortDate } from "../../model/format"
import type { JobListEntry, Label } from "../../model/types"
import { MatchMeter } from "../shared/match-meter"
import { LabelChip } from "../shared/label-chip"

/**
 * One job in the list: check and star controls, then company, title, match and labels. The
 * whole row opens the job; unseen jobs are bold.
 */
export function JobRow({
  entry,
  labels,
  now,
  open,
  checked,
  showStage,
  onOpen,
  onCheckedChange,
  onToggleStar,
  matchSummary,
}: {
  entry: JobListEntry
  /** The triage's labels, in display order. */
  labels: Array<Label>
  now: Date
  open: boolean
  checked: boolean
  /** Show the job's stage; off in folders that imply it. */
  showStage: boolean
  onOpen: () => void
  onCheckedChange: (checked: boolean) => void
  onToggleStar: () => void
  /** Optional match summary when the caller distinguishes unevaluated versions. */
  matchSummary?: ReactNode
}) {
  const { job, triage } = entry
  const unseen = !triage.seenAt
  return (
    <li
      data-job-id={job.id}
      className={cn(
        "group relative flex gap-1 border-b py-2.5 pr-4 pl-3 transition-colors hover:z-10 hover:shadow-[inset_1px_0_0_var(--border),inset_-1px_0_0_var(--border),0_1px_2px_0_rgb(0_0_0/0.08)]",
        unseen ? "bg-background" : "bg-muted/40",
        checked && "bg-sky-500/10",
        open && "bg-sky-500/15 shadow-[inset_3px_0_0_var(--color-sky-600)]"
      )}
    >
      <div className="relative z-10 flex flex-col items-center">
        <span className="flex size-9 items-center justify-center">
          <Checkbox
            aria-label={`Check ${job.title} at ${job.company}`}
            checked={checked}
            onCheckedChange={onCheckedChange}
          />
        </span>
        <button
          type="button"
          aria-label={triage.starredAt ? "Unstar" : "Star"}
          aria-pressed={triage.starredAt !== null}
          onClick={onToggleStar}
          className="flex size-8 items-center justify-center text-muted-foreground/60 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <Star
            aria-hidden="true"
            className={cn(
              "size-4",
              triage.starredAt && "fill-amber-400 text-amber-500"
            )}
          />
        </button>
      </div>

      <div className="min-w-0 flex-1 pt-1.5">
        <div className="flex items-baseline gap-3">
          {/* Stretched over the row, below the check and star controls. */}
          <button
            type="button"
            onClick={onOpen}
            aria-current={open ? "true" : undefined}
            className="min-w-0 flex-1 truncate text-left text-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
          >
            {unseen && <span className="sr-only">Unread, </span>}
            <span
              className={cn(
                unseen ? "font-semibold text-foreground" : "text-foreground/80"
              )}
            >
              {job.company}
            </span>
          </button>
          <time
            dateTime={DateTime.formatIso(job.datePosted)}
            className={cn(
              "shrink-0 text-xs tabular-nums",
              unseen ? "font-semibold text-foreground" : "text-muted-foreground"
            )}
          >
            {shortDate(job.datePosted, now)}
          </time>
        </div>
        <p
          className={cn(
            "mt-0.5 truncate text-sm",
            unseen ? "font-medium text-foreground" : "text-muted-foreground"
          )}
        >
          {job.title}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          {matchSummary ?? <MatchMeter summary={summarizeMatch(entry)} />}
          {job.locationTypes.length > 0 && (
            <span>
              {job.locationTypes
                .map((type) => locationTypeLabels[type])
                .join(" · ")}
            </span>
          )}
          {job.salary && (
            <span className="tabular-nums">{salaryLabel(job.salary)}</span>
          )}
          {job.offline && (
            <span className="inline-flex items-center gap-1 text-red-600">
              <WifiOff aria-hidden="true" className="size-3" />
              Closed
            </span>
          )}
        </div>
        {(labels.length > 0 || (showStage && triage.stage)) && (
          <div className="mt-2 flex flex-wrap gap-1">
            {showStage && triage.stage && (
              <span className="inline-flex h-5 items-center rounded-lg border px-1.5 text-[0.6875rem] font-medium text-foreground/80">
                {stageLabels[triage.stage]}
              </span>
            )}
            {labels.map((label) => (
              <LabelChip key={label.id} label={label} />
            ))}
          </div>
        )}
      </div>
    </li>
  )
}
