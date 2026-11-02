// PROTOTYPE: C/D/E control experiments on feat/criteria-ui; B stays unchanged.
import { useState } from "react"
import { Button } from "#components/ui/button"
import type { CriterionResult } from "../../../model/types"
import {
  byStatus,
  importanceLabel,
  meta,
  statusOrder,
  type Assessment,
} from "./shared"

type Importance = CriterionResult["importance"]
export type CriteriaFilter = "all" | Assessment
export const criteriaFilters = ["all", ...statusOrder] as const
export const criteriaImportances = ["required", "preferred"] as const

/** Globally orders status; stable ties retain source order, even in reverse. */
export function selectCriteriaRows(
  criteria: CriterionResult[],
  importance: readonly Importance[],
  filter: CriteriaFilter,
  reverse: boolean
) {
  return criteria
    .filter(
      (c) =>
        importance.includes(c.importance) &&
        (filter === "all" || c.assessment === filter)
    )
    .sort((a, b) => (reverse ? -1 : 1) * byStatus(a, b))
}

/** Local-only controls shared by the three round-two experiments. */
export function useCriteriaControls(criteria: CriterionResult[]) {
  const [filter, setFilter] = useState<CriteriaFilter>("all")
  const [importance, setImportance] = useState<Importance[]>([
    ...criteriaImportances,
  ])
  const [reverse, setReverse] = useState(false)
  const scoped = criteria.filter((c) => importance.includes(c.importance))
  return {
    filter,
    setFilter,
    importance,
    reverse,
    setReverse,
    rows: selectCriteriaRows(criteria, importance, filter, reverse),
    count: (status: CriteriaFilter) =>
      scoped.filter((c) => status === "all" || c.assessment === status).length,
    toggleImportance: (type: Importance) =>
      setImportance((previous) =>
        previous.includes(type)
          ? previous.length === 1
            ? previous
            : previous.filter((value) => value !== type)
          : [...previous, type]
      ),
  }
}

/** Matching segmented buttons for the explicitly labelled importance filter. */
export function CriteriaImportanceControls({
  controls,
}: {
  controls: ReturnType<typeof useCriteriaControls>
}) {
  return (
    <div role="group" aria-label="Criterion importance" className="space-y-1">
      <p className="text-xs text-muted-foreground">Importance</p>
      <div className="inline-flex -space-x-px">
        {criteriaImportances.map((type) => (
          <Button
            key={type}
            size="xs"
            variant={controls.importance.includes(type) ? "default" : "outline"}
            aria-pressed={controls.importance.includes(type)}
            disabled={
              controls.importance.includes(type) &&
              controls.importance.length === 1
            }
            className="disabled:opacity-100"
            onClick={() => controls.toggleImportance(type)}
          >
            {importanceLabel[type]}
          </Button>
        ))}
      </div>
    </div>
  )
}

/** Shared status names keep Not met and Unknown distinct. */
export function criteriaFilterLabel(filter: CriteriaFilter) {
  return filter === "all" ? "All" : meta[filter].label
}

/** Shows the full direction, rather than an ambiguous ascending icon alone. */
export function criteriaOrderLabel(reverse: boolean) {
  return reverse ? "Met → Unknown → Not met" : "Not met → Unknown → Met"
}
