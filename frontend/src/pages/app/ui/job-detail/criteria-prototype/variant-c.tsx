// PROTOTYPE: unified toolbar and sortable status header, feat/criteria-ui.
import { Button } from "#components/ui/button"
import type { CriterionResult } from "../../../model/types"
import { Evidence, importanceLabel, meta, StatusIcon } from "./shared"
import {
  criteriaFilters,
  criteriaFilterLabel,
  CriteriaImportanceControls,
  criteriaOrderLabel,
  useCriteriaControls,
} from "./criteria-controls"

/** C: equal-weight labelled segments, status-first table and header sorting. */
export function VariantC({ criteria }: { criteria: CriterionResult[] }) {
  const controls = useCriteriaControls(criteria)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3 border bg-muted/30 p-3">
        <div role="group" aria-label="Criterion status" className="space-y-1">
          <p className="text-xs text-muted-foreground">Status</p>
          <div className="flex flex-wrap -space-x-px gap-y-1">
            {criteriaFilters.map((filter) => (
              <Button
                key={filter}
                size="xs"
                variant={controls.filter === filter ? "default" : "outline"}
                aria-pressed={controls.filter === filter}
                onClick={() => controls.setFilter(filter)}
              >
                {criteriaFilterLabel(filter)} {controls.count(filter)}
              </Button>
            ))}
          </div>
        </div>
        <CriteriaImportanceControls controls={controls} />
      </div>
      <p className="text-xs text-muted-foreground">
        {controls.rows.length} criteria · {criteriaOrderLabel(controls.reverse)}
      </p>
      <table className="w-full text-left text-sm">
        <thead className="border-y bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th
              scope="col"
              aria-sort={controls.reverse ? "descending" : "ascending"}
              className="w-24"
            >
              <Button
                size="xs"
                variant="ghost"
                onClick={() => controls.setReverse(!controls.reverse)}
              >
                Status {controls.reverse ? "↓" : "↑"}
              </Button>
            </th>
            <th scope="col" className="px-2 py-2 font-medium">
              Criterion / evidence
            </th>
            <th scope="col" className="px-2 py-2 font-medium">
              Importance
            </th>
          </tr>
        </thead>
        <tbody>
          {controls.rows.map((c) => (
            <tr key={c.id} className="border-b align-top">
              <td className="px-2 py-3">
                <span
                  className={`flex items-center gap-1 text-xs ${meta[c.assessment].text}`}
                >
                  <StatusIcon assessment={c.assessment} />
                  {meta[c.assessment].label}
                </span>
              </td>
              <td className="px-2 py-3">
                <details>
                  <summary className="cursor-pointer rounded-sm focus-visible:outline-2">
                    {c.description}
                  </summary>
                  <div className="pt-3">
                    <Evidence criterion={c} showReason />
                  </div>
                </details>
              </td>
              <td className="px-2 py-3 text-xs text-muted-foreground">
                {importanceLabel[c.importance]}
              </td>
            </tr>
          ))}
          {controls.rows.length === 0 && (
            <tr>
              <td colSpan={3} className="p-4 text-sm text-muted-foreground">
                No criteria match these filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
