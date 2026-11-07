import { cn } from "cn"
import { labelColorClasses } from "../../model/display"
import type { Label } from "../../model/types"

export function LabelDot({ label }: { label: Label }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-2 shrink-0", labelColorClasses[label.color].dot)}
    />
  )
}

export function LabelChip({ label }: { label: Label }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-lg px-1.5 text-[0.6875rem] font-medium",
        labelColorClasses[label.color].chip
      )}
    >
      {label.name}
    </span>
  )
}
