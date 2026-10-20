import { CircleCheck, CircleHelp, CircleX } from "lucide-react"
import { cn } from "cn"
import { labelColorClasses } from "./model"
import type { Assessment, FitSummary, Label } from "./model"

/** Segmented bar of met / unknown / not-met criterions, with a "met of total" count. */
export function FitMeter({
  summary,
  className,
}: {
  summary: FitSummary | null
  className?: string
}) {
  if (!summary)
    return (
      <span className={cn("text-xs text-muted-foreground", className)}>
        Screening…
      </span>
    )
  const segment = (count: number) => `${(count / summary.total) * 100}%`
  return (
    <span
      className={cn("inline-flex items-center gap-2", className)}
      title={`${summary.met} met, ${summary.unknown} unknown, ${summary.notMet} not met`}
    >
      <span
        aria-hidden="true"
        className="flex h-1.5 w-14 overflow-hidden bg-muted"
      >
        <span
          className="bg-emerald-500"
          style={{ width: segment(summary.met) }}
        />
        <span
          className="bg-amber-400"
          style={{ width: segment(summary.unknown) }}
        />
        <span
          className="bg-red-400"
          style={{ width: segment(summary.notMet) }}
        />
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        <span className="sr-only">Criteria met: </span>
        {summary.met}/{summary.total}
      </span>
    </span>
  )
}

const assessmentMeta: Record<
  Assessment,
  { label: string; icon: typeof CircleCheck; className: string }
> = {
  met: { label: "Met", icon: CircleCheck, className: "text-emerald-600" },
  unknown: { label: "Unknown", icon: CircleHelp, className: "text-amber-600" },
  not_met: { label: "Not met", icon: CircleX, className: "text-red-600" },
}

export function AssessmentIcon({
  assessment,
  className,
}: {
  assessment: Assessment
  className?: string
}) {
  const meta = assessmentMeta[assessment]
  const Icon = meta.icon
  return (
    <Icon
      role="img"
      aria-label={meta.label}
      className={cn("size-4 shrink-0", meta.className, className)}
    />
  )
}

export function assessmentLabel(assessment: Assessment) {
  return assessmentMeta[assessment].label
}

export function LabelDot({ label }: { label: Label }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-2 shrink-0", labelColorClasses[label.color].dot)}
    />
  )
}

export function LabelChip({ label }: { label: Label }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center px-1.5 text-[0.6875rem] font-medium",
        labelColorClasses[label.color].chip
      )}
    >
      {label.name}
    </span>
  )
}
