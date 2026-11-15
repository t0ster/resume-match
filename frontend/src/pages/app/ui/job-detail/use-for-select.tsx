import type { MatchingScope } from "@repo/backend/profile/schema"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import type { JobListItem } from "../../model/types"

/** What a version is used for: matching this job or all jobs, or none (non-matchable). */
export type VersionUse = MatchingScope["kind"] | "export"

const uses = [
  { value: "job", label: "This job only" },
  { value: "global", label: "All jobs" },
  { value: "export", label: "Export only (not matched)" },
] as const satisfies ReadonlyArray<{ value: VersionUse; label: string }>

/** The version fields a use saves as, shaped like version creation and update. */
export const versionUseFields = (
  use: VersionUse,
  jobId: JobListItem["id"]
) => ({
  matchingScope:
    use === "job"
      ? ({ kind: "job", jobId } as const)
      : ({ kind: "global" } as const),
  nonMatchable: use === "export",
})

/** The footer hint for saving with a use. */
export const versionUseHint = (use: VersionUse) =>
  use === "job"
    ? "Saving runs analysis and 1 match."
    : use === "global"
      ? "Saving runs analysis and matching for all jobs."
      : "Not analyzed or matched."

/** The "Use for" select of the version editors. */
export function UseForSelect({
  value,
  onChange,
  disabled,
}: {
  value: VersionUse
  onChange: (use: VersionUse) => void
  disabled: boolean
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">Use for</span>
      <Select
        items={uses}
        disabled={disabled}
        value={value}
        onValueChange={(next) => {
          const use = uses.find((option) => option.value === next)
          if (use) onChange(use.value)
        }}
      >
        <SelectTrigger size="sm" aria-label="Use for">
          <SelectValue />
        </SelectTrigger>
        {/* Sized to its options, which are wider than the trigger; at the panel's bottom edge
            it opens above instead of clipping the last option. */}
        <SelectContent
          alignItemWithTrigger={false}
          className="w-auto min-w-(--anchor-width)"
        >
          <SelectGroup>
            {uses.map(({ value: use, label }) => (
              <SelectItem key={use} value={use}>
                {label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  )
}
