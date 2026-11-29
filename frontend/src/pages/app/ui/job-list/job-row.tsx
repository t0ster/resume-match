import { DateTime } from "effect"
import { Paperclip, Star, WifiOff } from "lucide-react"
import { cn } from "cn"
import { Checkbox } from "#components/ui/checkbox"
import { locationTypeLabels, stageLabels } from "../../model/display"
import { salaryLabel, postingDate } from "../../model/format"
import type { ResumeScope } from "../../model/resume-scope"
import type { JobListItem, ResumePickerItem } from "../../model/types"
import { IconAction } from "../shared/icon-action"
import { RowMetrics } from "./row-metrics"
import { JobLabelChips } from "../shared/label-chip"

/**
 * One job in the list: check control and star state, then company, title, the scope's metrics
 * and stage. The whole row opens the job; unseen jobs are bold.
 */
export function JobRow({
  item,
  scope,
  resumes,
  onInspect,
  now,
  open,
  checked,
  showStage,
  onOpen,
  writing,
  onToggleStar,
  onCheckedChange,
}: {
  item: JobListItem
  scope: ResumeScope
  resumes: ReadonlyArray<ResumePickerItem>
  /** Opens the job inspecting this resume's match. */
  onInspect: (resumeId: string) => void
  now: Date | null
  open: boolean
  checked: boolean
  /** Show the job's stage; off in folders that imply it. */
  showStage: boolean
  onOpen: () => void
  writing: boolean
  onToggleStar: () => void
  onCheckedChange: (checked: boolean) => void
}) {
  const unseen = !item.seen
  return (
    <li
      data-job-id={item.id}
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
            aria-label={`Check ${item.title} at ${item.company}`}
            checked={checked}
            onCheckedChange={onCheckedChange}
          />
        </span>
        <IconAction
          label={item.starred ? `Unstar ${item.title}` : `Star ${item.title}`}
          disabled={writing}
          onClick={onToggleStar}
        >
          <Star
            className={cn(
              "size-4",
              item.starred && "fill-amber-400 text-amber-500"
            )}
          />
        </IconAction>
      </div>
      <div className="min-w-0 flex-1 pt-1.5">
        <div className="flex items-baseline gap-3">
          {/* Stretched over the row, below the check control. */}
          <button
            type="button"
            onClick={onOpen}
            disabled={writing}
            aria-current={open ? "true" : undefined}
            className="min-w-0 flex-1 truncate text-left text-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
          >
            {unseen && <span className="sr-only">Unread, </span>}
            <span
              className={cn(
                unseen ? "font-semibold text-foreground" : "text-foreground/80"
              )}
            >
              {item.company}
            </span>
          </button>
          <time
            dateTime={DateTime.formatIso(item.datePosted)}
            className={cn(
              "shrink-0 text-xs tabular-nums",
              unseen ? "font-semibold text-foreground" : "text-muted-foreground"
            )}
          >
            {postingDate(item.datePosted, now)}
          </time>
        </div>
        <p
          className={cn(
            "mt-0.5 truncate text-sm",
            unseen ? "font-medium text-foreground" : "text-muted-foreground"
          )}
        >
          {item.title}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          <RowMetrics
            item={item}
            scope={scope}
            resumes={resumes}
            disabled={writing}
            onInspect={onInspect}
          />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          {item.locationTypes.length > 0 && (
            <span>
              {item.locationTypes
                .map((type) => locationTypeLabels[type])
                .join(" · ")}
            </span>
          )}
          {item.salary && (
            <span className="tabular-nums">{salaryLabel(item.salary)}</span>
          )}
          {item.offline && (
            <span className="inline-flex items-center gap-1 text-red-600">
              <WifiOff aria-hidden="true" className="size-3" />
              Closed
            </span>
          )}
          {item.artifactCount > 0 && (
            <span
              className="inline-flex items-center gap-1 tabular-nums"
              title={`${item.artifactCount} ${item.artifactCount === 1 ? "artifact" : "artifacts"}`}
            >
              <Paperclip aria-hidden="true" className="size-3" />
              {item.artifactCount}
              <span className="sr-only">
                {item.artifactCount === 1 ? " artifact" : " artifacts"}
              </span>
            </span>
          )}
        </div>
        {item.labelIds.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            <JobLabelChips labelIds={item.labelIds} />
          </div>
        )}
        {showStage && item.stage && (
          <div className="mt-2 flex flex-wrap gap-1">
            <span className="inline-flex h-5 items-center rounded-lg border px-1.5 text-[0.6875rem] font-medium text-foreground/80">
              {stageLabels[item.stage]}
            </span>
          </div>
        )}
      </div>
    </li>
  )
}
