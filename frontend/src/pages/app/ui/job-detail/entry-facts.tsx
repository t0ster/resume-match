import { cn } from "cn"
import {
  percentLabel,
  presentProfessionalismAspects,
  presentRowScores,
  rowScoreLabels,
} from "../../model/display"
import type {
  JobDetail,
  MatchState,
  ResumeMatchItem,
  RowScores,
} from "../../model/types"
import { CircleHelp } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "#components/ui/popover"
import { MatchMeter } from "../shared/match-meter"

/**
 * The inspected resume's required and preferred criteria met, experience match and level match,
 * and the job's posting quality. Five cells when the pane is wide enough, two columns otherwise.
 * The caller renders the Match heading.
 */
export function MatchFacts({
  detail,
  scores,
  // PROTOTYPE: ?metricHelp comparison swaps the help affordance; not for landing.
  Term = MetricTerm,
}: {
  detail: JobDetail
  scores: ResumeMatchItem["scores"]
  Term?: typeof MetricTerm
}) {
  if (detail.matchStatus === "none")
    return (
      <p className="text-sm text-muted-foreground">
        No resume has a match for this job.
      </p>
    )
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
              kind: detail.matchStatus === "processing" ? "matching" : "failed",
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
    <div className="@container">
      {/* 1px gaps over a border-coloured background draw the cell lines however cells wrap. */}
      <dl className="grid grid-cols-2 gap-px border bg-border text-sm @2xl:grid-cols-[repeat(5,minmax(max-content,1fr))]">
        {meters.map(({ label, help, match }) => (
          <div key={label} className={metricCell}>
            <Term label={label} help={help} />
            <dd>
              <MatchMeter match={match} className="flex-wrap" />
            </dd>
          </div>
        ))}
        {metrics.map((metric) => (
          <div key={metric.name} className={metricCell}>
            <Term label={metric.name} help={metric.description} />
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
  )
}

const unknownNote =
  "Unknown means the resume has too little evidence either way, not that the criterion failed."

/** Match strip criteria cells; counts are per importance, so they live here, not with the scores. */
const criteriaMetLabels = {
  required: {
    label: "Required met",
    help: `Required criteria the resume supports, out of all the job's required criteria. ${unknownNote}`,
  },
  preferred: {
    label: "Preferred met",
    help: `Nice-to-have criteria the resume supports, out of all the job's preferred criteria. ${unknownNote}`,
  },
  all: {
    label: "Criteria met",
    help: `Job criteria the resume supports, out of all the job's criteria. ${unknownNote}`,
  },
}

/** A metric name with a (?) button opening its explanation. */
export function MetricTerm({ label, help }: { label: string; help: string }) {
  return (
    <dt className={cn(metricLabel, "flex items-center gap-0.5")}>
      {label}
      <Popover>
        <PopoverTrigger
          aria-label={`About ${label.toLowerCase()}`}
          // 24px hit area; negative margins spend it in the cell padding so rows and columns keep their size.
          className="-my-1 -mr-1.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <CircleHelp aria-hidden="true" className="size-3.5" />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-64 text-sm font-normal tracking-normal normal-case"
        >
          <p className="font-medium">{label}</p>
          <p className="-mt-2 text-muted-foreground">{help}</p>
        </PopoverContent>
      </Popover>
    </dt>
  )
}

// An odd last cell spans both columns in the two-column layout so no empty cell shows.
const metricCell =
  "flex min-w-0 flex-col justify-between gap-1.5 bg-background px-2 py-3 last:odd:col-span-2 @2xl:last:odd:col-span-1"
// Tighter tracking and side padding than other uppercase labels keep all five labels and their
// help buttons on one line; five columns size to their content.
export const metricLabel =
  "text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase"

/**
 * Job classifier scores and the seven professionalism aspects;
 * absent results are left out.
 */
export function ClassifierFacts({
  scores,
  detail,
}: {
  scores: RowScores
  detail: JobDetail
}) {
  const shown = presentRowScores(scores)
  const aspects = detail.professionalismAspects
    ? presentProfessionalismAspects(detail.professionalismAspects)
    : []
  return (
    <section aria-labelledby="classifiers-heading" className="space-y-3">
      <h3 id="classifiers-heading" className="text-sm font-semibold">
        Classifiers
      </h3>
      {shown.length === 0 && aspects.length === 0 ? (
        <p className="text-sm text-muted-foreground">No results yet.</p>
      ) : (
        <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
          {shown.map((item) => (
            <div key={item.key} className="contents">
              <dt>{item.name}</dt>
              <dd className="text-right tabular-nums">
                {percentLabel(item.score)}
              </dd>
            </div>
          ))}
          {aspects.map((aspect) => (
            <div key={aspect.label} className="contents">
              <dt className="pl-4 text-muted-foreground">{aspect.label}</dt>
              <dd className="text-right tabular-nums">
                {percentLabel(aspect.score)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
