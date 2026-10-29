import {
  CircleCheck,
  CircleHelp,
  CircleX,
  MessageCircleQuestion,
} from "lucide-react"
import type { CriterionResult, JobDetail } from "../../model/types"

const assessmentMeta = {
  met: { label: "Met", icon: CircleCheck, className: "text-emerald-600" },
  unknown: { label: "Unknown", icon: CircleHelp, className: "text-amber-600" },
  not_met: { label: "Not met", icon: CircleX, className: "text-red-600" },
} satisfies Record<
  CriterionResult["assessment"],
  { label: string; icon: typeof CircleCheck; className: string }
>

/** Criterion assessments with both job quotes and cited resume lines; never starts matching. */
export function CriteriaSection({ detail }: { detail: JobDetail }) {
  return (
    <section aria-labelledby="criteria-heading" className="space-y-4">
      <h3 id="criteria-heading" className="text-sm font-semibold">
        Criteria
      </h3>
      {detail.matchStatus !== "ready" ? (
        <p className="text-sm text-muted-foreground">
          {detail.matchStatus === "processing"
            ? "Criterion results appear here once matching finishes."
            : detail.matchStatus === "failed"
              ? "Matching ended without criterion results."
              : "Criterion results appear here once a resume is matched."}
        </p>
      ) : detail.criteria.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This job has no extracted criteria.
        </p>
      ) : (
        (["required", "preferred"] as const).map((importance) => {
          const criteria = detail.criteria.filter(
            (criterion) => criterion.importance === importance
          )
          if (criteria.length === 0) return null
          return (
            <div key={importance} className="space-y-2">
              <h4 className="text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase">
                {importance === "required" ? "Required" : "Preferred"} ·{" "}
                {criteria.length}
              </h4>
              <ol className="divide-y border">
                {criteria.map((criterion) => (
                  <CriterionItem key={criterion.id} criterion={criterion} />
                ))}
              </ol>
            </div>
          )
        })
      )}
    </section>
  )
}

function CriterionItem({ criterion }: { criterion: CriterionResult }) {
  const { icon: Icon, label, className } = assessmentMeta[criterion.assessment]
  return (
    <li className="flex gap-3 p-4">
      <Icon
        role="img"
        aria-label={label}
        className={`mt-0.5 size-4 shrink-0 ${className}`}
      />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium">{criterion.description}</p>
        <p className="text-sm text-muted-foreground">{criterion.reason}</p>
        {criterion.jobQuotes.length > 0 && (
          <div aria-label="Job evidence" className="space-y-1 border-l-2 pl-3">
            <p className="text-xs font-medium text-muted-foreground">
              Job says
            </p>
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
          <ul
            aria-label="Resume evidence"
            className="space-y-1 border-l-2 pl-3"
          >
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
            <span>
              <span className="sr-only">Follow-up question: </span>
              {criterion.followUpQuestion}
            </span>
          </p>
        )}
      </div>
    </li>
  )
}
