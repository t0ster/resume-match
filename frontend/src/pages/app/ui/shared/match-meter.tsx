import { LoaderCircle } from "lucide-react"
import { cn } from "cn"
import type { MatchView } from "../../model/match-summary"

const rematchingIcon = (
  <LoaderCircle
    aria-label="Matching again"
    className="size-3 shrink-0 animate-spin text-muted-foreground"
  />
)

/**
 * Segmented bar of met / unknown / not-met criterions with a "met of total" count and required
 * misses, or the reason there are no counts.
 */
export function MatchMeter({
  view,
  className,
}: {
  view: MatchView
  className?: string
}) {
  switch (view.kind) {
    case "matching":
      return (
        <span
          className={cn(
            "inline-flex items-center gap-1.5 text-xs text-muted-foreground",
            className
          )}
        >
          <LoaderCircle aria-hidden="true" className="size-3 animate-spin" />
          Matching…
        </span>
      )
    case "not-matched":
      return (
        <span className={cn("text-xs text-muted-foreground", className)}>
          Not matched
        </span>
      )
    case "no-criteria":
      return (
        <span
          className={cn(
            "inline-flex items-center gap-1.5 text-xs text-muted-foreground",
            className
          )}
        >
          No criteria
          {view.rematching && rematchingIcon}
        </span>
      )
    case "counted": {
      const { counts } = view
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
          {view.rematching && rematchingIcon}
        </span>
      )
    }
  }
}
