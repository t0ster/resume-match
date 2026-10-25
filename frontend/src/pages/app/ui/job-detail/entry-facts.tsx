import {
  percentLabel,
  presentProfessionalismAspects,
  presentRowScores,
} from "../../model/display"
import { monthLabel } from "../../model/format"
import type { JobDetail, MatchState, RowScores } from "../../model/types"
import { MatchMeter } from "../shared/match-meter"

/** The match meter, as of the match's month. */
export function MatchFacts({ detail }: { detail: JobDetail }) {
  if (detail.matchStatus === "none")
    return (
      <section aria-labelledby="match-heading" className="space-y-3">
        <h3 id="match-heading" className="text-sm font-semibold">
          Match
        </h3>
        <p className="text-sm text-muted-foreground">
          No resume has a match for this job.
        </p>
      </section>
    )
  const match: MatchState =
    detail.matchStatus === "ready"
      ? { kind: "matched", asOf: detail.asOf, counts: detail.counts }
      : { kind: detail.matchStatus === "processing" ? "matching" : "failed" }
  return (
    <section aria-labelledby="match-heading" className="space-y-3">
      <h3 id="match-heading" className="text-sm font-semibold">
        Match
      </h3>
      <MatchMeter match={match} />
      {match.kind === "matched" && (
        <p className="text-xs text-muted-foreground">
          Assessed as of {monthLabel(match.asOf)}
        </p>
      )}
    </section>
  )
}

/**
 * Job-only and the inspected resume's classifier scores, and the seven professionalism aspects;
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
