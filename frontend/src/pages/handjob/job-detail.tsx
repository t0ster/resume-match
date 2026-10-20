import { useState } from "react"
import {
  ArrowLeft,
  Banknote,
  BriefcaseBusiness,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Loader,
  Mail,
  MapPin,
  MessageCircleQuestion,
  Star,
  Tag,
  WifiOff,
  X,
} from "lucide-react"
import { cn } from "cn"
import { Button, buttonVariants } from "#components/ui/button"
import { Separator } from "#components/ui/separator"
import { Textarea } from "#components/ui/textarea"
import {
  AssessmentIcon,
  FitMeter,
  LabelChip,
  assessmentLabel,
} from "./fit-parts"
import { IconAction } from "./job-list"
import { LabelMenu, StageMenu } from "./triage-menus"
import {
  countryLabel,
  employmentTypeLabels,
  locationTypeLabels,
  longDate,
  salaryLabel,
  stageLabels,
  summarizeFit,
} from "./model"
import type {
  CriterionMatch,
  Fit,
  Job,
  JobCriterion,
  Label,
  Resume,
  Stage,
} from "./model"
import type { TriageRow } from "./use-triage"

export interface DetailActions {
  setStage: (stage: Stage | null) => void
  toggleLabel: (labelId: string, on: boolean) => void
  toggleStar: () => void
  toggleHidden: () => void
  markUnseen: () => void
  saveNote: (note: string) => void
}

/** Reading pane: triage controls, criterion-by-criterion fit, note and job description. */
export function JobDetail({
  row,
  resume,
  labels,
  position,
  onPrevious,
  onNext,
  onClose,
  actions,
  className,
}: {
  row: TriageRow
  resume: Resume
  labels: Array<Label>
  position: { index: number; total: number }
  onPrevious: (() => void) | undefined
  onNext: (() => void) | undefined
  onClose: () => void
  actions: DetailActions
  className?: string
}) {
  const { job, fit } = row
  const labelById = new Map(labels.map((label) => [label.id, label]))
  const fitLabels = fit.labelIds.flatMap((id) => labelById.get(id) ?? [])

  return (
    <article
      aria-labelledby="job-detail-title"
      className={cn("flex min-h-0 flex-col", className)}
    >
      <div
        role="toolbar"
        aria-label="Job actions"
        className="flex h-12 shrink-0 items-center gap-0.5 border-b px-2"
      >
        <IconAction
          label="Back to list"
          onClick={onClose}
          className="md:hidden"
        >
          <ArrowLeft />
        </IconAction>
        <StageMenu
          value={fit.stage}
          onChange={actions.setStage}
          trigger={
            <Button variant="outline" size="xs" className="mr-1 ml-1">
              {fit.stage ? stageLabels[fit.stage] : "Inbox"}
              <ChevronDown data-icon="inline-end" aria-hidden="true" />
            </Button>
          }
        />
        <LabelMenu
          labels={labels}
          appliedLabelIds={new Set(fit.labelIds)}
          onToggle={actions.toggleLabel}
          trigger={
            <IconAction label="Label">
              <Tag />
            </IconAction>
          }
        />
        <IconAction
          label={fit.starredAt ? "Unstar (S)" : "Star (S)"}
          onClick={actions.toggleStar}
        >
          <Star
            className={cn(fit.starredAt && "fill-amber-400 text-amber-500")}
          />
        </IconAction>
        <IconAction
          label={fit.hiddenAt ? "Unhide (H)" : "Hide (H)"}
          onClick={actions.toggleHidden}
        >
          {fit.hiddenAt ? <Eye /> : <EyeOff />}
        </IconAction>
        <IconAction label="Mark as unread (U)" onClick={actions.markUnseen}>
          <Mail />
        </IconAction>
        <div className="ml-auto flex items-center gap-0.5">
          <span className="mr-2 hidden text-xs text-muted-foreground tabular-nums sm:inline">
            {position.index + 1} of {position.total}
          </span>
          <IconAction
            label="Newer (K)"
            disabled={!onPrevious}
            onClick={onPrevious}
          >
            <ChevronLeft />
          </IconAction>
          <IconAction label="Older (J)" disabled={!onNext} onClick={onNext}>
            <ChevronRight />
          </IconAction>
          <IconAction
            label="Close (Esc)"
            onClick={onClose}
            className="hidden md:inline-flex"
          >
            <X />
          </IconAction>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-3xl space-y-8 px-6 py-6 lg:px-8">
          <header className="space-y-4">
            <div className="flex items-start gap-4">
              <CompanyMark company={job.company} />
              <div className="min-w-0 flex-1">
                <h2
                  id="job-detail-title"
                  className="text-xl leading-tight font-semibold text-balance"
                >
                  {job.title}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {job.company}
                </p>
              </div>
              <a
                href={job.url}
                target="_blank"
                rel="noreferrer noopener"
                className={buttonVariants({
                  variant: "outline",
                  size: "xs",
                  className: "shrink-0",
                })}
              >
                Posting
                <ExternalLink data-icon="inline-end" aria-hidden="true" />
              </a>
            </div>

            {job.offline && (
              <p className="flex items-center gap-2 bg-red-500/10 px-3 py-2 text-sm text-red-700">
                <WifiOff aria-hidden="true" className="size-4" />
                This posting was no longer active on{" "}
                {longDate(job.lastFetchedAt)}.
              </p>
            )}

            <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
              {job.locationTypes.length > 0 && (
                <Fact icon={<MapPin />} term="Work arrangement">
                  {job.locationTypes
                    .map((type) => locationTypeLabels[type])
                    .join(", ")}
                </Fact>
              )}
              {job.employmentType && (
                <Fact icon={<BriefcaseBusiness />} term="Employment">
                  {employmentTypeLabels[job.employmentType]}
                </Fact>
              )}
              {job.candidateCountries.length > 0 && (
                <Fact icon={<Globe />} term="Candidates from">
                  {job.candidateCountries.map(countryLabel).join(", ")}
                </Fact>
              )}
              {job.salary && (
                <Fact icon={<Banknote />} term="Salary">
                  <span className="tabular-nums">
                    {salaryLabel(job.salary)}
                  </span>
                </Fact>
              )}
              <Fact icon={<CalendarDays />} term="Posted">
                <time dateTime={job.datePosted}>
                  {longDate(job.datePosted)}
                </time>
              </Fact>
            </dl>

            {fitLabels.length > 0 && (
              <ul aria-label="Labels" className="flex flex-wrap gap-1.5">
                {fitLabels.map((label) => (
                  <li key={label.id} className="flex">
                    <LabelChip label={label} />
                  </li>
                ))}
              </ul>
            )}
          </header>

          <CriteriaSection job={job} fit={fit} resume={resume} />

          <NoteEditor
            key={`${fit.candidateId}|${fit.jobId}`}
            note={fit.note}
            onSave={actions.saveNote}
          />

          <section
            aria-labelledby="job-description-heading"
            className="space-y-3"
          >
            <h3 id="job-description-heading" className="text-sm font-semibold">
              Job description
            </h3>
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

function Fact({
  icon,
  term,
  children,
}: {
  icon: React.ReactNode
  term: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center gap-1.5">
      <dt className="flex items-center [&_svg]:size-3.5">
        <span aria-hidden="true">{icon}</span>
        <span className="sr-only">{term}</span>
      </dt>
      <dd className="text-foreground/80">{children}</dd>
    </div>
  )
}

/** Initials tile standing in for a company logo. */
function CompanyMark({ company }: { company: string }) {
  const initials = company
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.at(0)?.toUpperCase())
    .join("")
  return (
    <span
      aria-hidden="true"
      className="flex size-11 shrink-0 items-center justify-center bg-foreground text-sm font-semibold text-background"
    >
      {initials}
    </span>
  )
}

function CriteriaSection({
  job,
  fit,
  resume,
}: {
  job: Job
  fit: Fit
  resume: Resume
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
          Criterion-by-criterion results for “{resume.title}” appear here once
          matching finishes.
        </p>
      </section>
    )

  const criterionById = new Map(
    job.criteria.map((criterion) => [criterion.id, criterion])
  )
  const lineById = new Map(resume.lines.map((line) => [line.id, line.text]))

  return (
    <section aria-labelledby="fit-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="fit-heading" className="text-sm font-semibold">
            Fit for “{resume.title}”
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
  const evidence = match.candidateEvidenceIds.flatMap((id) => {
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

/** Private note on the fit; saves on blur or ⌘/Ctrl+Enter. */
function NoteEditor({
  note,
  onSave,
}: {
  note: string | null
  onSave: (note: string) => void
}) {
  const [draft, setDraft] = useState(note ?? "")
  const [savedAt, setSavedAt] = useState<Date>()
  const dirty = draft !== (note ?? "")

  const save = () => {
    if (!dirty) return
    onSave(draft)
    setSavedAt(new Date())
  }

  return (
    <section aria-labelledby="note-heading" className="space-y-2">
      <div className="flex items-baseline justify-between">
        <label
          id="note-heading"
          htmlFor="fit-note"
          className="text-sm font-semibold"
        >
          Notes
        </label>
        <span aria-live="polite" className="text-xs text-muted-foreground">
          {dirty ? "Unsaved changes" : savedAt ? "Saved" : ""}
        </span>
      </div>
      <Textarea
        id="fit-note"
        value={draft}
        placeholder="Recruiter contacts, interview dates, questions to ask…"
        rows={3}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save()
        }}
      />
      <Separator className="mt-6" />
    </section>
  )
}
