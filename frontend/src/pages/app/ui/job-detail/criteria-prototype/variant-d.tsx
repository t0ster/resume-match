// PROTOTYPE: quiet toolbar and criterion-first hierarchy, feat/criteria-ui.
import { Button } from "#components/ui/button"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
} from "#components/ui/dropdown-menu"
import type { CriterionResult } from "../../../model/types"
import { Evidence, importanceLabel, meta, StatusIcon } from "./shared"
import {
  criteriaFilters,
  criteriaFilterLabel,
  criteriaImportances,
  criteriaOrderLabel,
  useCriteriaControls,
} from "./criteria-controls"

/** D: quiet status navigation, independent dropdown choices and criterion-first rows. */
export function VariantD({ criteria }: { criteria: CriterionResult[] }) {
  const controls = useCriteriaControls(criteria)
  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label="Criterion status"
        className="flex flex-wrap gap-1 border-b"
      >
        {criteriaFilters.map((filter) => (
          <Button
            key={filter}
            variant="ghost"
            size="sm"
            aria-pressed={controls.filter === filter}
            className={
              controls.filter === filter
                ? "border-b-2 border-foreground bg-muted"
                : "text-muted-foreground"
            }
            onClick={() => controls.setFilter(filter)}
          >
            {criteriaFilterLabel(filter)} {controls.count(filter)}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="xs" />}>
            Importance:{" "}
            {criteriaImportances
              .filter((type) => controls.importance.includes(type))
              .map((type) => importanceLabel[type])
              .join(" + ")}{" "}
            ▾
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {criteriaImportances.map((type) => (
              <DropdownMenuCheckboxItem
                key={type}
                checked={controls.importance.includes(type)}
                disabled={
                  controls.importance.includes(type) &&
                  controls.importance.length === 1
                }
                closeOnClick={false}
                onCheckedChange={() => controls.toggleImportance(type)}
              >
                {importanceLabel[type]}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => controls.setReverse(!controls.reverse)}
        >
          Status: {criteriaOrderLabel(controls.reverse)}{" "}
          {controls.reverse ? "↓" : "↑"}
        </Button>
      </div>
      <table className="w-full text-left text-sm">
        <caption className="pb-2 text-left text-xs text-muted-foreground">
          {controls.rows.length} criteria · Expand a criterion for evidence
        </caption>
        <thead className="border-b text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="py-2 font-medium">
              Criterion
            </th>
            <th
              scope="col"
              className="w-24 pl-3 font-medium"
              aria-sort={controls.reverse ? "descending" : "ascending"}
            >
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {controls.rows.map((c) => (
            <tr key={c.id} className="border-b align-top">
              <td className="py-3">
                <details>
                  <summary className="cursor-pointer rounded-sm focus-visible:outline-2">
                    {c.description}
                  </summary>
                  <div className="pt-3">
                    <Evidence criterion={c} showReason />
                  </div>
                </details>
                <p className="mt-1 pl-4 text-xs text-muted-foreground">
                  {importanceLabel[c.importance]}
                </p>
              </td>
              <td className="py-3 pl-3">
                <span
                  className={`flex items-center gap-1 text-xs ${meta[c.assessment].text}`}
                >
                  <StatusIcon assessment={c.assessment} />
                  {meta[c.assessment].label}
                </span>
              </td>
            </tr>
          ))}
          {controls.rows.length === 0 && (
            <tr>
              <td colSpan={2} className="py-4 text-muted-foreground">
                No criteria match these filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
