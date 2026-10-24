import { cn } from "cn"
import { percentLabel, presentRowScores } from "../../model/display"
import type { RowScores } from "../../model/types"

/** Compact row scores, e.g. "CV 82%"; classifiers without a result are left out. */
export function ClassifierScores({
  scores,
  className,
}: {
  scores: RowScores
  className?: string
}) {
  const shown = presentRowScores(scores)
  if (shown.length === 0) return null
  return (
    <span className={cn("inline-flex gap-2 tabular-nums", className)}>
      {shown.map((item) => (
        <span key={item.key} title={item.name}>
          <span aria-hidden="true">{item.short}</span>
          <span className="sr-only">{item.name}</span>{" "}
          {percentLabel(item.score)}
        </span>
      ))}
    </span>
  )
}
