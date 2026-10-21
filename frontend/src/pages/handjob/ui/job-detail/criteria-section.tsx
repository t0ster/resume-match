import { Loader, MessageCircleQuestion } from "lucide-react"
import { summarizeFit } from "../../model/fit-summary"
import type {
  Candidate,
  CriterionMatch,
  Fit,
  Job,
  JobCriterion,
} from "../../model/types"
import { AssessmentIcon, assessmentLabel } from "../shared/assessment-icon"
import { FitMeter } from "../shared/fit-meter"

export function CriteriaSection({
  job,
  fit,
  candidate,
}: {
  job: Job
  fit: Fit
  candidate: Candidate
}) {
  const summary = summarizeFit(job, fit)
  const matches = fit.criterionMatches
  if (!job.criteria || !matches || !summary)
    return (
      <section
        aria-labelledby="fit-heading"
        className="border border-dashed p-5"
      >
        <h3
          id="fit-heading"
          className="flex items-center gap-2 text-sm font-semibold"
        >
          <Loader
            aria-hidden="true"
            className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none"
          />
          Screening in progress
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Criterion-by-criterion results for “{candidate.title}” appear here
          once matching finishes.
        </p>
      </section>
    )

  const criterionById = new Map(
    job.criteria.map((criterion) => [criterion.id, criterion])
  )
  const lineById = new Map(
    candidate.resume.lines.map((line) => [line.id, line.text])
  )

  return (
    <section aria-labelledby="fit-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="fit-heading" className="text-sm font-semibold">
            Fit for “{candidate.title}”
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {summary.met} of {summary.total} criteria met
            {summary.unknown > 0 && ` · ${summary.unknown} to clarify`}
            {summary.requiredNotMet > 0 && (
              <span className="text-red-700">
                {" "}
                · {summary.requiredNotMet} required not met
              </span>
            )}
          </p>
        </div>
        <FitMeter summary={summary} />
      </div>
      <ol className="divide-y border">
        {matches.map((match) => {
          const criterion = criterionById.get(match.criterionId)
          return criterion ? (
            <CriterionItem
              key={match.criterionId}
              criterion={criterion}
              match={match}
              lineById={lineById}
            />
          ) : null
        })}
      </ol>
    </section>
  )
}

function CriterionItem({
  criterion,
  match,
  lineById,
}: {
  criterion: JobCriterion
  match: CriterionMatch
  lineById: Map<string, string>
}) {
  const evidence = match.resumeEvidenceIds.flatMap((id) => {
    const text = lineById.get(id)
    return text ? [{ id, text }] : []
  })
  return (
    <li className="flex gap-3 p-4">
      <AssessmentIcon assessment={match.assessment} className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <p className="text-sm font-medium">{criterion.description}</p>
          <span className="text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase">
            {criterion.importance === "required" ? "Required" : "Preferred"}
          </span>
          <span className="sr-only">: {assessmentLabel(match.assessment)}</span>
        </div>
        <p className="text-sm text-muted-foreground">{match.reason}</p>
        {evidence.length > 0 && (
          <ul
            aria-label="Resume evidence"
            className="space-y-1 border-l-2 pl-3"
          >
            {evidence.map((line) => (
              <li key={line.id} className="flex gap-2 text-xs leading-5">
                <span className="w-7 shrink-0 font-mono text-muted-foreground/70">
                  {line.id}
                </span>
                <span className="text-foreground/80">
                  {line.text.replace(/^#+\s*/, "")}
                </span>
              </li>
            ))}
          </ul>
        )}
        {match.followUpQuestion && (
          <p className="flex gap-2 bg-amber-500/10 px-3 py-2 text-sm text-amber-900">
            <MessageCircleQuestion
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0"
            />
            <span>
              <span className="sr-only">Follow-up question: </span>
              {match.followUpQuestion}
            </span>
          </p>
        )}
      </div>
    </li>
  )
}
