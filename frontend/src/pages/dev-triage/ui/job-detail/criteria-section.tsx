import { Loader, MessageCircleQuestion } from "lucide-react"
import { summarizeMatch } from "../../model/match-summary"
import type {
  ResumeBucket,
  CriterionAssessment,
  JobListEntry,
  JobCriterion,
} from "../../model/types"
import { AssessmentIcon, assessmentLabel } from "../shared/assessment-icon"
import { MatchMeter } from "../shared/match-meter"
import { MarkdownContent } from "#components/ui/markdown-content"

export function CriteriaSection({
  entry,
  bucket,
  evidenceLabel = "Resume evidence",
}: {
  entry: JobListEntry
  bucket: ResumeBucket
  /** Evidence refers to a version when embedded in a version comparison. */
  evidenceLabel?: string
}) {
  const { job, match } = entry
  const summary = summarizeMatch(entry)
  const assessments = match.criterionAssessments
  if (!job.structured || !assessments || !summary)
    return (
      <section
        aria-labelledby="match-heading"
        className="rounded-lg border border-dashed p-5"
      >
        <h3
          id="match-heading"
          className="flex items-center gap-2 text-sm font-semibold"
        >
          <Loader
            aria-hidden="true"
            className="size-4 animate-spin text-muted-foreground"
          />
          Screening in progress
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Criterion-by-criterion results for “{bucket.title}” appear here once
          screening finishes.
        </p>
      </section>
    )

  const criterionById = new Map(
    job.structured.criterions.map((criterion) => [criterion.id, criterion])
  )
  const lineById = new Map(
    bucket.original.status === "ready"
      ? bucket.original.structured.lines.map((line) => [line.id, line.text])
      : []
  )

  return (
    <section aria-labelledby="match-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="match-heading" className="text-sm font-semibold">
            Screening results for “{bucket.title}”
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {summary.met} of {summary.total} criteria met
            {match.asOf && ` · as of ${match.asOf}`}
            {match.status === "processing" &&
              " · re-screening, showing previous results"}
            {summary.unknown > 0 && ` · ${summary.unknown} to clarify`}
            {summary.requiredNotMet > 0 && (
              <span className="text-red-700">
                {" "}
                · {summary.requiredNotMet} required not met
              </span>
            )}
          </p>
        </div>
        <MatchMeter summary={summary} />
      </div>
      <ol className="divide-y overflow-hidden rounded-lg border">
        {assessments.map((assessment) => {
          const criterion = criterionById.get(assessment.criterionId)
          return (
            <CriterionItem
              key={assessment.criterionId}
              criterion={criterion}
              assessment={assessment}
              lineById={lineById}
              evidenceLabel={evidenceLabel}
            />
          )
        })}
      </ol>
    </section>
  )
}

function CriterionItem({
  criterion,
  assessment,
  lineById,
  evidenceLabel,
}: {
  criterion: JobCriterion | undefined
  assessment: CriterionAssessment
  lineById: Map<string, string>
  evidenceLabel: string
}) {
  const evidence = assessment.resumeEvidenceIds.map((id) => ({
    id,
    text: lineById.get(id) ?? "Resume evidence unavailable",
  }))
  return (
    <li className="flex gap-3 p-4">
      <AssessmentIcon assessment={assessment.assessment} className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <p className="text-sm font-medium">
            {criterion?.description ??
              `Criterion unavailable (${assessment.criterionId})`}
          </p>
          <span className="text-xs font-medium text-muted-foreground">
            {criterion
              ? criterion.importance === "required"
                ? "Required"
                : "Preferred"
              : ""}
          </span>
          <span className="sr-only">
            : {assessmentLabel(assessment.assessment)}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">{assessment.reason}</p>
        {evidence.length > 0 && (
          <ul aria-label={evidenceLabel} className="space-y-1 border-l-2 pl-3">
            {evidence.map((line) => (
              <li key={line.id} className="flex gap-2 text-xs leading-5">
                <span className="w-7 shrink-0 font-mono text-muted-foreground/70">
                  {line.id}
                </span>
                <div className="markdown-compact min-w-0 flex-1 text-foreground/80">
                  <MarkdownContent markdown={line.text} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {assessment.followUpQuestion && (
          <p className="flex gap-2 bg-amber-500/10 px-3 py-2 text-sm text-amber-900">
            <MessageCircleQuestion
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0"
            />
            <span>
              <span className="sr-only">Follow-up question: </span>
              {assessment.followUpQuestion}
            </span>
          </p>
        )}
      </div>
    </li>
  )
}
