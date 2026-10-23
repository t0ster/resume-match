import { cn } from "cn"
import { percentLabel, presentRowClassifiers } from "../../model/display"
import type { ClassifierResults } from "../../model/types"

/** Compact row scores, e.g. "CV 82%"; classifiers without a result are left out. */
export function ClassifierScores({
  classifiers,
  className,
}: {
  classifiers: ClassifierResults
  className?: string
}) {
  const shown = presentRowClassifiers(classifiers)
  if (shown.length === 0) return null
  return (
    <span className={cn("inline-flex gap-2 tabular-nums", className)}>
      {shown.map((item) => (
        <span key={item.id} title={item.name}>
          <span aria-hidden="true">{item.short}</span>
          <span className="sr-only">{item.name}</span>{" "}
          {percentLabel(item.score)}
        </span>
      ))}
    </span>
  )
}
