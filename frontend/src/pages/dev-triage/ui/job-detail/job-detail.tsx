import { cn } from "cn"
import type { ReactNode } from "react"
import { longDate } from "../../model/format"
import type { JobListEntry, Label, ResumeBucket } from "../../model/types"
import type { TriageActions } from "../../model/triage-controls"
import { CriteriaSection } from "./criteria-section"
import { JobDetailToolbar } from "./job-detail-toolbar"
import { JobHeader } from "./job-header"
import { NoteEditor } from "./note-editor"

const titleId = "job-detail-title"

/** Reading pane: triage controls, the match criterion by criterion, note and job description. */
export function JobDetail({
  entry,
  bucket,
  labels,
  actions,
  onMarkUnseen,
  onSaveNote,
  position,
  onPrevious,
  onNext,
  onClose,
  className,
  matchContent,
}: {
  entry: JobListEntry
  bucket: ResumeBucket
  labels: Array<Label>
  actions: TriageActions
  onMarkUnseen: () => void
  onSaveNote: (note: string) => void
  position: { index: number; total: number }
  onPrevious: (() => void) | undefined
  onNext: (() => void) | undefined
  onClose: () => void
  className?: string
  /** Optional version comparison in place of the default single-resume assessment. */
  matchContent?: ReactNode
}) {
  const { job, triage } = entry
  const labelById = new Map(labels.map((label) => [label.id, label]))
  return (
    <article
      aria-labelledby={titleId}
      className={cn("flex min-h-0 flex-col", className)}
    >
      <JobDetailToolbar
        triage={triage}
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
            labels={triage.labelIds.flatMap((id) => labelById.get(id) ?? [])}
            titleId={titleId}
          />
          {matchContent ?? <CriteriaSection entry={entry} bucket={bucket} />}
          {/* Remounts per job so a draft never carries over to another job. */}
          <NoteEditor
            key={`${entry.resumeId}|${job.id}`}
            note={triage.note}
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
