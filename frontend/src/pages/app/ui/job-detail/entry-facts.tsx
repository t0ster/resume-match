import { percentLabel, rowScoreLabels } from "../../model/display"
import type { JobDetail, MatchState, ResumeMatchItem } from "../../model/types"
import { useId } from "react"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "#components/ui/tooltip"
import { MatchMeter } from "../shared/match-meter"

/**
 * The inspected resume's required and preferred criteria met, experience match and level match,
 * and the job's posting quality. Five cells when the pane is wide enough, two columns otherwise.
 * The caller renders the Match heading.
 */
export function MatchFacts({
  detail,
  scores,
  noMatch,
}: {
  detail: JobDetail
  scores: ResumeMatchItem["scores"]
  /** Shown instead of the facts when the inspected version has no match. */
  noMatch: string
}) {
  if (detail.matchStatus === "none")
    return <p className="text-sm text-muted-foreground">{noMatch}</p>
  const meters: { label: string; help: string; match: MatchState }[] =
    detail.matchStatus === "ready"
      ? (["required", "preferred"] as const).map((importance) => ({
          ...criteriaMetLabels[importance],
          match: {
            kind: "matched",
            asOf: detail.asOf,
            counts: detail.counts[importance],
          },
        }))
      : [
          {
            ...criteriaMetLabels.all,
            match: {
              kind:
                detail.matchStatus === "processing"
                  ? "matching"
                  : detail.matchStatus === "failed"
                    ? "failed"
                    : "unassessed",
            },
          },
        ]
  const metrics = [
    { ...rowScoreLabels.cvRelevance, score: scores.cvRelevance },
    { ...rowScoreLabels.seniorityFit, score: scores.seniorityFit },
    {
      ...rowScoreLabels.jobProfessionalism,
      score: detail.scores.jobProfessionalism,
    },
  ]
  return (
    <TooltipProvider>
      <div className="@container">
        {/* 1px gaps over a border-coloured background draw the cell lines however cells wrap. */}
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border text-sm @2xl:grid-cols-[repeat(5,minmax(max-content,1fr))]">
          {meters.map(({ label, help, match }) => (
            <div key={label} className={metricCell}>
              <MetricTerm label={label} help={help} />
              <dd>
                <MatchMeter match={match} className="flex-wrap" />
              </dd>
            </div>
          ))}
          {metrics.map((metric) => (
            <div key={metric.name} className={metricCell}>
              <MetricTerm label={metric.name} help={metric.description} />
              <dd className="tabular-nums">
                {metric.score === undefined ? (
                  <span className="text-muted-foreground">
                    <span aria-hidden="true">–</span>
                    <span className="sr-only">No result</span>
                  </span>
                ) : (
                  percentLabel(metric.score)
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </TooltipProvider>
  )
}

/** Match strip criteria cells; counts are per importance, so they live here, not with the scores. */
const criteriaMetLabels = {
  required: {
    label: "Required met",
    help: "Required criteria supported by your resume, out of the total. Unknown means insufficient evidence.",
  },
  preferred: {
    label: "Preferred met",
    help: "Preferred criteria supported by your resume, out of the total. Unknown means insufficient evidence.",
  },
  all: {
    label: "Criteria met",
    help: "Criteria supported by your resume, out of the total. Unknown means insufficient evidence.",
  },
}

/**
 * A metric name with a dotted underline whose Tooltip explains it on hover and keyboard focus.
 * Tooltips are visual only, so the trigger also describes itself with the same text.
 */
function MetricTerm({ label, help }: { label: string; help: string }) {
  const helpId = useId()
  return (
    <dt className={metricLabel}>
      <Tooltip>
        <TooltipTrigger
          aria-describedby={helpId}
          // -my-1 keeps the 24px hit area from growing the row.
          className="-my-1 inline-flex min-h-6 cursor-help items-center rounded-sm text-left underline decoration-muted-foreground/60 decoration-dotted underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {label}
        </TooltipTrigger>
        <TooltipContent className="block max-w-64 text-left text-xs font-normal tracking-normal normal-case">
          {help}
        </TooltipContent>
      </Tooltip>
      <span id={helpId} className="sr-only">
        {help}
      </span>
    </dt>
  )
}

// An odd last cell spans both columns in the two-column layout so no empty cell shows.
const metricCell =
  "flex min-w-0 flex-col justify-between gap-1.5 bg-background px-2 py-3 last:odd:col-span-2 @2xl:last:odd:col-span-1"
// Tight side padding keeps all five labels on one line; five columns size to their content.
const metricLabel = "text-xs font-medium text-muted-foreground"
