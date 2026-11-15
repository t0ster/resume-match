import { LoaderCircle } from "lucide-react"
import { cn } from "cn"
import type { MatchState } from "../../model/types"

/**
 * Segmented bar of met / unknown / not-met criterions with a "met of total" count and required
 * misses, or the reason there are no counts.
 */
export function MatchMeter({
  match,
  className,
}: {
  match: MatchState
  className?: string
}) {
  switch (match.kind) {
    case "unassessed":
      return (
        <span className={cn("text-xs text-muted-foreground", className)}>
          Not assessed
        </span>
      )
    case "matching":
      return (
        <span
          className={cn(
            "inline-flex items-center gap-1.5 text-xs text-muted-foreground",
            className
          )}
        >
          <LoaderCircle aria-hidden="true" className="size-3 animate-spin" />
          Assessing…
        </span>
      )
    case "failed":
      return (
        <span className={cn("text-xs text-red-700", className)}>
          Assessment failed
        </span>
      )
    case "matched": {
      const { counts } = match
      if (counts.total === 0)
        return (
          <span className={cn("text-xs text-muted-foreground", className)}>
            No criteria
          </span>
        )
      const segment = (count: number) => `${(count / counts.total) * 100}%`
      return (
        <span
          className={cn("inline-flex items-center gap-2", className)}
          title={`${counts.met} met, ${counts.unknown} unknown, ${counts.notMet} not met`}
        >
          <span
            aria-hidden="true"
            className="flex h-1.5 w-14 overflow-hidden bg-muted"
          >
            <span
              className="bg-emerald-500"
              style={{ width: segment(counts.met) }}
            />
            <span
              className="bg-amber-400"
              style={{ width: segment(counts.unknown) }}
            />
            <span
              className="bg-red-400"
              style={{ width: segment(counts.notMet) }}
            />
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            <span className="sr-only">Criteria met: </span>
            {counts.met}/{counts.total}
          </span>
          {counts.requiredNotMet > 0 && (
            <span className="text-xs text-red-700 tabular-nums">
              {counts.requiredNotMet} required missing
            </span>
          )}
        </span>
      )
    }
  }
}
