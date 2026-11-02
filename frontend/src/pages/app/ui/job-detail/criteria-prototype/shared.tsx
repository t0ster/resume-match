// PROTOTYPE: throwaway, see branch prototype/criteria-ui
import {
  CircleCheck,
  CircleHelp,
  CircleX,
  MessageCircleQuestion,
} from "lucide-react"
import type { CriterionResult } from "../../../model/types"

export type Assessment = CriterionResult["assessment"]

export const meta = {
  not_met: {
    label: "Not met",
    icon: CircleX,
    text: "text-red-600",
  },
  unknown: {
    label: "Unknown",
    icon: CircleHelp,
    text: "text-amber-600",
  },
  met: {
    label: "Met",
    icon: CircleCheck,
    text: "text-emerald-600",
  },
} satisfies Record<Assessment, unknown>

export const statusOrder: Assessment[] = ["not_met", "unknown", "met"]

export const byStatus = (a: CriterionResult, b: CriterionResult) =>
  statusOrder.indexOf(a.assessment) - statusOrder.indexOf(b.assessment)

export function StatusIcon({
  assessment,
  className = "",
}: {
  assessment: Assessment
  className?: string
}) {
  const { icon: Icon, label, text } = meta[assessment]
  return (
    <Icon
      role="img"
      aria-label={label}
      className={`size-4 shrink-0 ${text} ${className}`}
    />
  )
}

/** Job quotes, resume lines and follow-up question of one criterion. */
export function Evidence({
  criterion,
  showReason = false,
}: {
  criterion: CriterionResult
  showReason?: boolean
}) {
  return (
    <div className="space-y-2">
      {showReason && (
        <p className="text-sm text-muted-foreground">{criterion.reason}</p>
      )}
      {criterion.jobQuotes.length > 0 && (
        <div className="space-y-1 border-l-2 pl-3">
          <p className="text-xs font-medium text-muted-foreground">Job says</p>
          {criterion.jobQuotes.map((quote, index) => (
            <blockquote
              key={index}
              className="text-xs leading-5 whitespace-pre-wrap text-foreground/80"
            >
              {quote}
            </blockquote>
          ))}
        </div>
      )}
      {criterion.resumeLines.length > 0 && (
        <ul className="space-y-1 border-l-2 pl-3">
          {criterion.resumeLines.map((line, index) => (
            <li
              key={`${line.id}:${index}`}
              className="flex gap-2 text-xs leading-5"
            >
              <span className="w-7 shrink-0 font-mono text-muted-foreground/70">
                {line.id}
              </span>
              <span className="whitespace-pre-wrap text-foreground/80">
                {line.text ?? "Resume evidence unavailable"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {criterion.followUpQuestion && (
        <p className="flex gap-2 bg-amber-500/10 px-3 py-2 text-sm text-amber-900">
          <MessageCircleQuestion
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
          />
          <span>{criterion.followUpQuestion}</span>
        </p>
      )}
    </div>
  )
}

export const importanceLabel = {
  required: "Required",
  preferred: "Preferred",
} as const
