import { LoaderCircle } from "lucide-react"
import { Button } from "#components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import { percentLabel, rowScoreLabels } from "../../model/display"
import { scopedMatches } from "../../model/resume-scope"
import type { ResumeScope } from "../../model/resume-scope"
import type {
  JobListItem,
  ResumeMatchItem,
  ResumePickerItem,
} from "../../model/types"
import { MatchMeter } from "../shared/match-meter"

/**
 * A row's metrics in the sidebar scope: one chip per resume with a match across all resumes, or
 * the scope resume's criteria, experience match and level match.
 */
export function RowMetrics({
  item,
  scope,
  resumes,
  disabled,
  onInspect,
}: {
  item: JobListItem
  scope: ResumeScope
  resumes: ReadonlyArray<ResumePickerItem>
  disabled: boolean
  /** Opens the job inspecting this resume's match. */
  onInspect: (resumeId: string) => void
}) {
  const matches = scopedMatches(item, scope)
  if (scope.kind !== "all")
    return matches.map((match) => (
      <span
        key={match.resumeId}
        className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5"
      >
        <MatchMeter match={match.match} />
        <Scores match={match} />
      </span>
    ))
  const byId = new Map(resumes.map((resume) => [resume.id, resume]))
  return matches.map((match) => {
    const resume = byId.get(match.resumeId)
    const title = resume?.title ?? "Resume"
    // The chip shows the resume's best version; name it when the resume has several.
    const bestVersion =
      resume && resume.versions.length > 1
        ? resume.versions.find(
            (version) => version.id === match.resumeVersionId
          )?.title
        : undefined
    return (
      <Tooltip key={match.resumeId}>
        <TooltipTrigger
          render={
            <Button
              variant="outline"
              size="xs"
              disabled={disabled}
              onClick={() => onInspect(match.resumeId)}
              className="relative z-10 h-6 max-w-44 gap-1 bg-background px-1.5 text-[0.6875rem] font-normal tracking-normal text-foreground normal-case"
            />
          }
        >
          <span className="sr-only">Inspect </span>
          <span className="truncate">{title}</span>
          <ChipValue match={match} />
          {bestVersion !== undefined && (
            <span className="sr-only">, best version: {bestVersion}</span>
          )}
        </TooltipTrigger>
        <TooltipContent side="bottom" align="start" className="block">
          <p className="font-semibold">{title}</p>
          {bestVersion !== undefined && <p>Best version: {bestVersion}</p>}
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 [&_*]:text-inherit">
            <MatchMeter match={match.match} />
            <Scores match={match} />
          </span>
        </TooltipContent>
      </Tooltip>
    )
  })
}

/** "Experience 82% Level 70%"; missing scores are left out. */
function Scores({ match }: { match: ResumeMatchItem }) {
  const { cvRelevance, seniorityFit } = match.scores
  return (
    <span className="inline-flex gap-2 tabular-nums">
      {cvRelevance !== undefined && (
        <span title={rowScoreLabels.cvRelevance.name}>
          <span aria-hidden="true">{rowScoreLabels.cvRelevance.short}</span>
          <span className="sr-only">
            {rowScoreLabels.cvRelevance.name}
          </span>{" "}
          {percentLabel(cvRelevance)}
        </span>
      )}
      {seniorityFit !== undefined && (
        <span title={rowScoreLabels.seniorityFit.name}>
          <span aria-hidden="true">{rowScoreLabels.seniorityFit.short}</span>
          <span className="sr-only">
            {rowScoreLabels.seniorityFit.name}
          </span>{" "}
          {percentLabel(seniorityFit)}
        </span>
      )}
    </span>
  )
}

/** The chip's experience match (CV relevance), or why it has none. */
function ChipValue({ match }: { match: ResumeMatchItem }) {
  const score = match.scores.cvRelevance
  if (score === undefined && match.match.kind === "matching")
    return (
      <>
        <LoaderCircle
          aria-hidden="true"
          className="size-3 shrink-0 animate-spin text-muted-foreground"
        />
        <span className="sr-only">Matching…</span>
      </>
    )
  if (score === undefined && match.match.kind === "failed")
    return <span className="shrink-0 text-red-700">Failed</span>
  return score === undefined ? (
    <span className="shrink-0 text-muted-foreground">
      <span aria-hidden="true">–</span>
      <span className="sr-only">
        No {rowScoreLabels.cvRelevance.name.toLowerCase()}
      </span>
    </span>
  ) : (
    <span className="shrink-0 font-semibold tabular-nums">
      <span className="sr-only">{rowScoreLabels.cvRelevance.name} </span>
      {percentLabel(score)}
    </span>
  )
}
