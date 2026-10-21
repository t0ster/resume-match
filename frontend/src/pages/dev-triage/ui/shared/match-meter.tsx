import { cn } from "cn"
import type { MatchSummary } from "../../model/match-summary"

/** Segmented bar of met / unknown / not-met criterions, with a "met of total" count. */
export function MatchMeter({
  summary,
  className,
}: {
  summary: MatchSummary | null
  className?: string
}) {
  if (!summary)
    return (
      <span className={cn("text-xs text-muted-foreground", className)}>
        Screening…
      </span>
    )
  const segment = (count: number) =>
    `${summary.total ? (count / summary.total) * 100 : 0}%`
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
