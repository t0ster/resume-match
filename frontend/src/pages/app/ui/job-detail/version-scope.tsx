import type { MatchingScope } from "@repo/backend/profile/schema"
import { CirclePause, FileOutput, Layers, Target } from "lucide-react"
import { Badge } from "#components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"

/** What a version is matched against. */
export function VersionScope({
  scope,
  nonMatchable,
  matchingStopped,
  inButton = false,
}: {
  scope: MatchingScope
  nonMatchable: boolean
  matchingStopped: boolean
  inButton?: boolean
}) {
  const Icon = matchingStopped
    ? CirclePause
    : nonMatchable
      ? FileOutput
      : scope.kind === "job"
        ? Target
        : Layers
  const label = matchingStopped
    ? "Matching stopped; its earlier matches still score jobs."
    : nonMatchable
      ? "This version is not matched; it is kept for export."
      : scope.kind === "job"
        ? "This version matches only this job."
        : "This version matches all your imported jobs, including future imports."
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          inButton ? (
            <span />
          ) : (
            <Badge variant="outline" className="size-6 p-1 transition-none" />
          )
        }
        tabIndex={inButton ? undefined : 0}
        role="img"
        aria-label={label}
        className="inline-flex shrink-0 align-middle text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon aria-hidden="true" className="size-3.5" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
