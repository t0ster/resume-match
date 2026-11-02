import {
  percentLabel,
  presentProfessionalismAspects,
  presentRowScores,
} from "../../model/display"
import type {
  JobDetail,
  MatchState,
  ResumeMatchItem,
  RowScores,
} from "../../model/types"
import { MatchMeter } from "../shared/match-meter"

/**
 * The inspected resume's criteria met, CV relevance and seniority fit, and the job's
 * professionalism. The caller renders the Match heading.
 */
export function MatchFacts({
  detail,
  scores,
  matched,
}: {
  detail: JobDetail
  scores: ResumeMatchItem["scores"]
  /** Whether any resume has a match for the job, inspected or not. */
  matched: boolean
}) {
  if (detail.matchStatus === "none")
    return (
      <p className="text-sm text-muted-foreground">
        {matched
          ? "Choose a resume to see its match."
          : "No resume has a match for this job."}
      </p>
    )
  const meters: { label: string | null; match: MatchState }[] =
    detail.matchStatus === "ready"
      ? (["required", "preferred"] as const).map((importance) => ({
          label: importance === "required" ? "Required" : "Preferred",
          match: {
            kind: "matched",
            asOf: detail.asOf,
            counts: detail.counts[importance],
          },
        }))
      : [
          {
            label: null,
            match: {
              kind: detail.matchStatus === "processing" ? "matching" : "failed",
            },
          },
        ]
  const metrics = [
    { name: "CV relevance", score: scores.cvRelevance },
    { name: "Seniority fit", score: scores.seniorityFit },
    { name: "Job professionalism", score: detail.scores.jobProfessionalism },
  ]
  return (
    <dl className="grid grid-cols-2 border text-sm sm:grid-cols-4">
      <div className="space-y-1.5 p-3">
        <dt className={metricLabel}>Criteria met</dt>
        {meters.map(({ label, match }) => (
          <dd key={label} className="flex items-center gap-2">
            {label && (
              <span className="w-14 text-xs text-muted-foreground">
                {label}
              </span>
            )}
            <MatchMeter match={match} />
          </dd>
        ))}
      </div>
      {metrics.map((metric) => (
        <div key={metric.name} className="space-y-1.5 border-l p-3">
          <dt className={metricLabel}>{metric.name}</dt>
          <dd className="tabular-nums">
            {metric.score === undefined ? (
              <span className="text-muted-foreground">–</span>
            ) : (
              percentLabel(metric.score)
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

const metricLabel =
  "text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase"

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
