import { percentLabel, presentRowScores } from "../../model/display"
import { monthLabel } from "../../model/format"
import type { MatchState, RowScores } from "../../model/types"
import { MatchMeter } from "../shared/match-meter"

/** The match meter, as of the match's month. */
export function MatchFacts({ match }: { match: MatchState }) {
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

/** Stored row classifier scores; absent results are left out. */
export function ClassifierFacts({ scores }: { scores: RowScores }) {
  const shown = presentRowScores(scores)
  return (
    <section aria-labelledby="classifiers-heading" className="space-y-3">
      <h3 id="classifiers-heading" className="text-sm font-semibold">
        Classifiers
      </h3>
      {shown.length === 0 ? (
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
        </dl>
      )}
    </section>
  )
}
