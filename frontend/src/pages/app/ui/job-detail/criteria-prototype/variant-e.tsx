// PROTOTYPE: globally grouped status sections, feat/criteria-ui.
import { Button } from "#components/ui/button"
import type { CriterionResult } from "../../../model/types"
import {
  Evidence,
  importanceLabel,
  meta,
  statusOrder,
  StatusIcon,
} from "./shared"
import {
  CriteriaImportanceControls,
  criteriaOrderLabel,
  useCriteriaControls,
} from "./criteria-controls"

/** E: status sections make the global grouping explicit across importance types. */
export function VariantE({ criteria }: { criteria: CriterionResult[] }) {
  const controls = useCriteriaControls(criteria)
  const order = controls.reverse ? [...statusOrder].reverse() : statusOrder
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <CriteriaImportanceControls controls={controls} />
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Status order</p>
          <Button
            variant="outline"
            size="xs"
            onClick={() => controls.setReverse(!controls.reverse)}
          >
            {criteriaOrderLabel(controls.reverse)}{" "}
            {controls.reverse ? "↓" : "↑"}
          </Button>
        </div>
      </div>
      {order.map((status) => {
        const rows = controls.rows.filter((c) => c.assessment === status)
        return (
          <section
            key={status}
            aria-label={`${meta[status].label} criteria`}
            className="border"
          >
            <h4 className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2 text-sm font-medium">
              <StatusIcon assessment={status} />
              {meta[status].label}
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                {rows.length}
              </span>
            </h4>
            {rows.length === 0 && (
              <p className="px-3 py-3 text-xs text-muted-foreground">
                No {meta[status].label.toLowerCase()} criteria for the selected
                importance.
              </p>
            )}
            {rows.map((c) => (
              <details
                key={c.id}
                className="border-b px-3 py-3 last:border-b-0"
              >
                <summary className="cursor-pointer rounded-sm text-sm focus-visible:outline-2">
                  {c.description}{" "}
                  <span className="ml-2 text-xs text-muted-foreground">
                    · {importanceLabel[c.importance]}
                  </span>
                </summary>
                <div className="pt-3">
                  <Evidence criterion={c} showReason />
                </div>
              </details>
            ))}
          </section>
        )
      })}
    </div>
  )
}
