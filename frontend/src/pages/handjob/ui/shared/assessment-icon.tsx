import { CircleCheck, CircleHelp, CircleX } from "lucide-react"
import { cn } from "cn"
import type { Assessment } from "../../model/types"

const assessmentMeta: Record<
  Assessment,
  { label: string; icon: typeof CircleCheck; className: string }
> = {
  met: { label: "Met", icon: CircleCheck, className: "text-emerald-600" },
  unknown: { label: "Unknown", icon: CircleHelp, className: "text-amber-600" },
  not_met: { label: "Not met", icon: CircleX, className: "text-red-600" },
}

export function AssessmentIcon({
  assessment,
  className,
}: {
  assessment: Assessment
  className?: string
}) {
  const meta = assessmentMeta[assessment]
  const Icon = meta.icon
  return (
    <Icon
      role="img"
      aria-label={meta.label}
      className={cn("size-4 shrink-0", meta.className, className)}
    />
  )
}

export function assessmentLabel(assessment: Assessment) {
  return assessmentMeta[assessment].label
}
