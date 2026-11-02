// PROTOTYPE: throwaway, see branch prototype/criteria-ui
import { useState } from "react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import type { CriterionResult } from "../../../model/types"
import {
  type Assessment,
  byStatus,
  Evidence,
  importanceLabel,
  meta,
  StatusIcon,
} from "./shared"

const filters = {
  all: { label: "All", test: () => true },
  not_met: { label: "Not met", test: (a: Assessment) => a === "not_met" },
  unknown: { label: "Unknown", test: (a: Assessment) => a === "unknown" },
  met: { label: "Met", test: (a: Assessment) => a === "met" },
} as const

/** One flat dense list, importance as a badge, filter chips, one open row at a time. */
export function VariantB({ criteria }: { criteria: CriterionResult[] }) {
  const [filter, setFilter] = useState<keyof typeof filters>("all")
  const [importance, setImportance] = useState<CriterionResult["importance"][]>(
    ["required", "preferred"]
  )
  const [openId, setOpenId] = useState<string>()
  const scoped = criteria.filter((c) => importance.includes(c.importance))
  const rows = scoped
    .filter((c) => filters[filter].test(c.assessment))
    .sort((a, b) =>
      a.importance === b.importance
        ? byStatus(a, b)
        : a.importance === "required"
          ? -1
          : 1
    )
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(filters) as (keyof typeof filters)[]).map((key) => (
          <Button
            key={key}
            variant="outline"
            size="xs"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={cn(
              "border px-2 py-0.5 text-xs tabular-nums",
              filter === key
                ? "border-foreground bg-foreground text-background"
                : "hover:bg-muted"
            )}
          >
            {filters[key].label}{" "}
            {scoped.filter((c) => filters[key].test(c.assessment)).length}
          </Button>
        ))}
        <div
          role="group"
          aria-label="Criterion importance"
          className="ml-auto inline-flex -space-x-px"
        >
          {(["required", "preferred"] as const).map((type) => {
            const selected = importance.includes(type)
            return (
              <Button
                key={type}
                variant="outline"
                size="xs"
                aria-pressed={selected}
                disabled={selected && importance.length === 1}
                className={cn(
                  "rounded-none px-2 text-xs disabled:opacity-100",
                  selected
                    ? "border-foreground bg-foreground text-background"
                    : "hover:bg-muted"
                )}
                onClick={() =>
                  setImportance((previous) =>
                    previous.includes(type)
                      ? previous.length === 1
                        ? previous
                        : previous.filter((value) => value !== type)
                      : [...previous, type]
                  )
                }
              >
                {importanceLabel[type]}
              </Button>
            )
          })}
        </div>
      </div>
      <table className="w-full border text-sm">
        <thead className="bg-muted/50 text-left text-[0.6875rem] tracking-wider text-muted-foreground uppercase">
          <tr>
            <th className="w-24 px-2 py-1.5 font-medium">Status</th>
            <th className="px-2 py-1.5 font-medium">Criterion</th>
            <th className="w-24 px-2 py-1.5 font-medium">Type</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <Row
              key={c.id}
              criterion={c}
              open={openId === c.id}
              onToggle={() => setOpenId(openId === c.id ? undefined : c.id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Row({
  criterion,
  open,
  onToggle,
}: {
  criterion: CriterionResult
  open: boolean
  onToggle: () => void
}) {
  return (
    <>
      <tr
        onClick={onToggle}
        aria-expanded={open}
        className={cn(
          "cursor-pointer border-t hover:bg-muted",
          open && "bg-muted"
        )}
      >
        <td className="px-2 py-1.5">
          <span
            className={cn(
              "flex items-center gap-1.5 text-xs",
              meta[criterion.assessment].text
            )}
          >
            <StatusIcon assessment={criterion.assessment} />
            {meta[criterion.assessment].label}
          </span>
        </td>
        <td className="px-2 py-1.5">
          <button
            type="button"
            aria-expanded={open}
            className="w-full text-left"
            onClick={(event) => {
              event.stopPropagation()
              onToggle()
            }}
          >
            {criterion.description}
          </button>
        </td>
        <td className="px-2 py-1.5">
          <span
            className={cn(
              "border px-1.5 py-0.5 text-[0.6875rem]",
              criterion.importance === "required"
                ? "border-foreground/40 font-medium"
                : "text-muted-foreground"
            )}
          >
            {importanceLabel[criterion.importance]}
          </span>
        </td>
      </tr>
      {open && (
        <tr className="bg-muted/30">
          <td />
          <td colSpan={2} className="px-2 pt-1 pb-3">
            <Evidence criterion={criterion} showReason />
          </td>
        </tr>
      )}
    </>
  )
}
