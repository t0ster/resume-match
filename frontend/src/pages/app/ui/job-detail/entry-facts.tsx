import {
  percentLabel,
  presentProfessionalismAspects,
  presentRowScores,
  rowClassifiers,
} from "../../model/display"
import type {
  JobDetail,
  MatchState,
  ResumeMatchItem,
  RowScores,
} from "../../model/types"
import { MatchMeter } from "../shared/match-meter"

/**
 * The inspected resume's required and preferred criteria met, experience match and level match,
 * and the job's posting quality. Five cells when the pane is wide enough, two columns otherwise.
 * The caller renders the Match heading.
 */
export function MatchFacts({
  detail,
  scores,
}: {
  detail: JobDetail
  scores: ResumeMatchItem["scores"]
}) {
  if (detail.matchStatus === "none")
    return (
      <p className="text-sm text-muted-foreground">
        No resume has a match for this job.
      </p>
    )
  const meters: { label: string; match: MatchState }[] =
    detail.matchStatus === "ready"
      ? (["required", "preferred"] as const).map((importance) => ({
          label: importance === "required" ? "Required met" : "Preferred met",
          match: {
            kind: "matched",
            asOf: detail.asOf,
            counts: detail.counts[importance],
          },
        }))
      : [
          {
            label: "Criteria met",
            match: {
              kind: detail.matchStatus === "processing" ? "matching" : "failed",
            },
          },
        ]
  const [experience, level, posting] = rowClassifiers
  const metrics = [
    { name: experience.name, score: scores.cvRelevance },
    { name: level.name, score: scores.seniorityFit },
    { name: posting.name, score: detail.scores.jobProfessionalism },
  ]
  return (
    <div className="@container">
      {/* 1px gaps over a border-coloured background draw the cell lines however cells wrap. */}
      <dl className="grid grid-cols-2 gap-px border bg-border text-sm @2xl:grid-cols-5">
        {meters.map(({ label, match }) => (
          <div key={label} className={metricCell}>
            <dt className={metricLabel}>{label}</dt>
            <dd>
              <MatchMeter match={match} className="flex-wrap" />
            </dd>
          </div>
        ))}
        {metrics.map((metric) => (
          <div key={metric.name} className={metricCell}>
            <dt className={metricLabel}>{metric.name}</dt>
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

// An odd last cell spans both columns in the two-column layout so no empty cell shows.
const metricCell =
  "flex min-w-0 flex-col justify-between gap-1.5 bg-background px-2 py-3 last:odd:col-span-2 @2xl:last:odd:col-span-1"
// Tighter tracking and side padding than other uppercase labels keep all five on one line at the
// five-column threshold.
const metricLabel =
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
