import { cn } from "cn"
import { longDate } from "../../model/format"
import type { Candidate, Label } from "../../model/types"
import type { FitActions } from "../../state/use-triage-actions"
import type { TriageRow } from "../../state/use-triage-store"
import { CriteriaSection } from "./criteria-section"
import { JobDetailToolbar } from "./job-detail-toolbar"
import { JobHeader } from "./job-header"
import { NoteEditor } from "./note-editor"

const titleId = "job-detail-title"

/** Reading pane: triage controls, criterion-by-criterion fit, note and job description. */
export function JobDetail({
  row: { job, fit },
  candidate,
  labels,
  actions,
  onMarkUnseen,
  onSaveNote,
  position,
  onPrevious,
  onNext,
  onClose,
  className,
}: {
  row: TriageRow
  candidate: Candidate
  labels: Array<Label>
  actions: FitActions
  onMarkUnseen: () => void
  onSaveNote: (note: string) => void
  position: { index: number; total: number }
  onPrevious: (() => void) | undefined
  onNext: (() => void) | undefined
  onClose: () => void
  className?: string
}) {
  const labelById = new Map(labels.map((label) => [label.id, label]))
  return (
    <article
      aria-labelledby={titleId}
      className={cn("flex min-h-0 flex-col", className)}
    >
      <JobDetailToolbar
        fit={fit}
        labels={labels}
        actions={actions}
        onMarkUnseen={onMarkUnseen}
        position={position}
        onPrevious={onPrevious}
        onNext={onNext}
        onClose={onClose}
      />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-3xl space-y-8 px-6 py-6 lg:px-8">
          <JobHeader
            job={job}
            labels={fit.labelIds.flatMap((id) => labelById.get(id) ?? [])}
            titleId={titleId}
          />
          <CriteriaSection job={job} fit={fit} candidate={candidate} />
          {/* Remounts per fit so a draft never carries over to another job. */}
          <NoteEditor
            key={`${fit.candidateId}|${fit.jobId}`}
            note={fit.note}
            onSave={onSaveNote}
          />
          <section
            aria-labelledby="job-description-heading"
            className="space-y-3"
          >
            <h3 id="job-description-heading" className="text-sm font-semibold">
              Job description
            </h3>
            {/* Markdown shown as text; never rendered as HTML. */}
            <pre className="font-sans text-sm leading-6 break-words whitespace-pre-wrap text-foreground/90">
              {job.markdown}
            </pre>
            <p className="text-xs text-muted-foreground">
              Last fetched {longDate(job.lastFetchedAt)} · {job.id}
            </p>
          </section>
        </div>
      </div>
    </article>
  )
}
