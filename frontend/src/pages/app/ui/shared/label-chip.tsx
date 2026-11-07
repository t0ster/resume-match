import { cn } from "cn"
import { labelColorClasses } from "../../model/labels"
import type { SavedLabel } from "../../model/types"
import { useLabelCatalog } from "../../state/label-catalog"

/** A saved label's decorative color, always accompanied by its name. */
export function LabelDot({ label }: { label: SavedLabel }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-2 shrink-0", labelColorClasses[label.color].dot)}
    />
  )
}

/** Resolves memberships against the profile catalog; unknown IDs are not shown as names. */
export function JobLabelChips({
  labelIds,
}: {
  labelIds: ReadonlyArray<string>
}) {
  const labels = useLabelCatalog()
  return labels
    .filter((label) => labelIds.includes(label.id))
    .map((label) => (
      <span
        key={label.id}
        className={cn(
          "inline-flex h-5 shrink-0 items-center rounded-lg px-1.5 text-[0.6875rem] font-medium",
          labelColorClasses[label.color].chip
        )}
      >
        {label.name}
      </span>
    ))
}
