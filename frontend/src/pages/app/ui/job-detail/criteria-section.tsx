import { Fragment, useId, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useServerFn } from "@tanstack/react-start"
import {
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CircleX,
  MessageCircleQuestion,
} from "lucide-react"
import { Badge } from "#components/ui/badge"
import { Button } from "#components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group"
import type { CriterionResult, JobDetail } from "../../model/types"
import { MarkdownContent } from "#components/ui/markdown-content"
import type { ResumeCitation } from "./side-panel"
import { assessJobMatches } from "#pages/app/api/app.functions.ts"
import {
  jobListQueryKey,
  jobMatchQueryKey,
  jobQueryKey,
} from "#pages/app/api/app.queries.ts"

type Assessment = CriterionResult["assessment"]
type Importance = CriterionResult["importance"]
type CriteriaStatusFilter = "all" | Assessment
type CriteriaImportanceFilter = "all" | Importance
/** One sorted column; `reverse` flips that column's default order. */
type CriteriaSort = { column: "status" | "importance"; reverse: boolean }

const assessmentMeta = {
  not_met: { label: "Not met", icon: CircleX, className: "text-red-600" },
  unknown: { label: "Unknown", icon: CircleHelp, className: "text-amber-600" },
  met: { label: "Met", icon: CircleCheck, className: "text-emerald-600" },
} satisfies Record<
  Assessment,
  { label: string; icon: typeof CircleCheck; className: string }
>

const importanceLabel = { required: "Required", preferred: "Preferred" }
const criteriaImportanceFilters = ["all", "required", "preferred"] as const
// Same as the Match strip's metric labels.
const filterLabel = "text-xs font-medium text-muted-foreground"
// Matches the compact house buttons; pressed items use the primary fill.
const criteriaFilterItemClass =
  "h-7 min-w-0 border-border group-data-[spacing=0]/toggle-group:px-3 aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/80"
const assessmentOrder: Assessment[] = ["met", "unknown", "not_met"]
// The house badge style has no fill or border; Required is filled, Preferred outlined.
// A shared em min-width fits "Preferred" so both badges match and scale with text size.
const importanceBadgeClass = {
  required:
    "min-w-[8.5em] border border-primary bg-primary px-1.5 py-0.5 text-primary-foreground",
  preferred: "min-w-[8.5em] border border-foreground/40 px-1.5 py-0.5",
}
const importanceOrder: Importance[] = ["required", "preferred"]
// Filter order is a product choice, independent of the sort order.
const criteriaStatusFilters = ["all", "met", "not_met", "unknown"] as const

/**
 * Filters by importance and status, then orders by the primary sorted column and breaks its ties
 * by the other column in its default order; reversing flips only the primary column. The sort is
 * stable, so full ties keep their extracted order.
 */
export function selectCriteriaRows(
  criteria: CriterionResult[],
  importance: CriteriaImportanceFilter,
  filter: CriteriaStatusFilter,
  sort: CriteriaSort
) {
  const byStatus = (a: CriterionResult, b: CriterionResult) =>
    assessmentOrder.indexOf(a.assessment) -
    assessmentOrder.indexOf(b.assessment)
  const byImportance = (a: CriterionResult, b: CriterionResult) =>
    importanceOrder.indexOf(a.importance) -
    importanceOrder.indexOf(b.importance)
  return criteria
    .filter(
      (c) =>
        (importance === "all" || c.importance === importance) &&
        (filter === "all" || c.assessment === filter)
    )
    .sort((a, b) => {
      const [primary, secondary] =
        sort.column === "status"
          ? [byStatus, byImportance]
          : [byImportance, byStatus]
      return (sort.reverse ? -1 : 1) * primary(a, b) || secondary(a, b)
    })
}

/**
 * Criterion assessments with filters, status sorting and expandable evidence. Assessing starts
 * only from its Assess button, for every version of the inspected resume.
 */
export function CriteriaSection({
  detail,
  assess,
  onCite,
}: {
  detail: JobDetail
  /** The resume and job an Assess click assesses; undefined when the job cannot be assessed. */
  assess: { resumeId: string; jobId: string } | undefined
  /** Opens the resume preview at a cited line. */
  onCite: (citation: ResumeCitation) => void
}) {
  return (
    <section aria-labelledby="criteria-heading" className="space-y-4">
      <h3 id="criteria-heading" className="text-sm font-semibold">
        Criteria
      </h3>
      {detail.matchStatus !== "ready" ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground">
            {detail.matchStatus === "processing"
              ? "Criterion results appear here once the assessment finishes."
              : detail.matchStatus === "failed"
                ? "The assessment ended without criterion results."
                : "Criteria are assessed on request."}
          </p>
          {assess && detail.matchStatus !== "processing" && (
            <AssessButton {...assess} retry={detail.matchStatus === "failed"} />
          )}
        </div>
      ) : detail.criteria.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This job has no extracted criteria.
        </p>
      ) : (
        <CriteriaTable criteria={detail.criteria} onCite={onCite} />
      )}
    </section>
  )
}

/** How long after a request its match is read again; the assessment starts asynchronously. */
const assessStartMs = 1_000

/** Requests the resume's assessments against the job, then reads the job and its matches again. */
function AssessButton({
  resumeId,
  jobId,
  retry,
}: {
  resumeId: string
  jobId: string
  retry: boolean
}) {
  const client = useQueryClient()
  const assessFn = useServerFn(assessJobMatches)
  const mutation = useMutation({
    mutationFn: async () => {
      const accepted = await assessFn({ data: { resumeId, jobId } })
      if (!accepted) throw new Error("This job cannot be assessed.")
      await new Promise((resolve) => setTimeout(resolve, assessStartMs))
      await Promise.all([
        client.invalidateQueries({ queryKey: [...jobMatchQueryKey, jobId] }),
        client.invalidateQueries({ queryKey: [...jobQueryKey, jobId] }),
        client.invalidateQueries({ queryKey: jobListQueryKey }),
      ])
    },
  })
  return (
    <>
      <Button
        size="sm"
        variant={retry ? "outline" : "default"}
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        {mutation.isPending ? "Starting…" : retry ? "Assess again" : "Assess"}
      </Button>
      {mutation.isError && (
        <p role="alert" className="text-sm text-red-700">
          {mutation.error.message}
        </p>
      )}
    </>
  )
}

function CriteriaTable({
  criteria,
  onCite,
}: {
  criteria: CriterionResult[]
  onCite: (citation: ResumeCitation) => void
}) {
  const [filter, setFilter] = useState<CriteriaStatusFilter>("all")
  const [importance, setImportance] = useState<CriteriaImportanceFilter>("all")
  const [sort, setSort] = useState<CriteriaSort>({
    column: "importance",
    reverse: false,
  })
  // Selecting the sorted column reverses it; another column starts in its default order.
  const sortBy = (column: CriteriaSort["column"]) =>
    setSort((previous) => ({
      column,
      reverse: previous.column === column && !previous.reverse,
    }))
  const sortArrow = (column: CriteriaSort["column"]) =>
    sort.column === column ? (sort.reverse ? " ↓" : " ↑") : ""
  const ariaSort = (column: CriteriaSort["column"]) =>
    sort.column === column
      ? sort.reverse
        ? "descending"
        : "ascending"
      : undefined
  // Several rows may be open at once; the parent remounts per job.
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set())
  const evidenceIdPrefix = useId()
  const toggleOpen = (id: string) =>
    setOpenIds((previous) => {
      const next = new Set(previous)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const scoped = criteria.filter(
    (c) => importance === "all" || c.importance === importance
  )
  const rows = selectCriteriaRows(criteria, importance, filter, sort)
  const count = (status: CriteriaStatusFilter) =>
    scoped.filter((c) => status === "all" || c.assessment === status).length
  return (
    <div className="space-y-3">
      {/* Same surface, border and label style as the Match strip above. */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border bg-background px-3 py-3">
        <div className="space-y-1.5">
          <p id="criteria-status-label" className={filterLabel}>
            Status
          </p>
          <ToggleGroup
            aria-labelledby="criteria-status-label"
            variant="outline"
            spacing={0}
            value={[filter]}
            onValueChange={([next]) => {
              const status = criteriaStatusFilters.find((s) => s === next)
              // Pressing the active item empties the group; keep it selected.
              if (status) setFilter(status)
            }}
            className="flex-wrap gap-y-1"
          >
            {criteriaStatusFilters.map((status) => (
              <ToggleGroupItem
                key={status}
                value={status}
                className={criteriaFilterItemClass}
              >
                {status === "all" ? "All" : assessmentMeta[status].label}{" "}
                {count(status)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="space-y-1.5">
          <p id="criteria-importance-label" className={filterLabel}>
            Importance
          </p>
          <ToggleGroup
            aria-labelledby="criteria-importance-label"
            variant="outline"
            spacing={0}
            value={[importance]}
            onValueChange={([next]) => {
              const type = criteriaImportanceFilters.find((t) => t === next)
              if (type) setImportance(type)
            }}
          >
            {criteriaImportanceFilters.map((type) => (
              <ToggleGroupItem
                key={type}
                value={type}
                className={criteriaFilterItemClass}
              >
                {type === "all" ? "All" : importanceLabel[type]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {rows.length} criteria ·{" "}
        {sort.column === "status"
          ? `Status: ${sort.reverse ? "Not met → Unknown → Met" : "Met → Unknown → Not met"} · then importance: Required → Preferred`
          : `Importance: ${sort.reverse ? "Preferred → Required" : "Required → Preferred"} · then status: Met → Unknown → Not met`}
      </p>
      <table className="w-full text-left text-sm">
        <thead className="border-y bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="w-7">
              <span className="sr-only">Evidence</span>
            </th>
            <th scope="col" aria-sort={ariaSort("status")} className="w-24">
              <Button
                size="xs"
                variant="ghost"
                onClick={() => sortBy("status")}
              >
                Status{sortArrow("status")}
              </Button>
            </th>
            <th scope="col" className="px-2 py-2 font-medium">
              Criterion / evidence
            </th>
            <th scope="col" aria-sort={ariaSort("importance")}>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => sortBy("importance")}
              >
                Importance{sortArrow("importance")}
              </Button>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const {
              icon: Icon,
              label,
              className,
            } = assessmentMeta[c.assessment]
            const open = openIds.has(c.id)
            const evidenceId = `${evidenceIdPrefix}-evidence-${c.id}`
            return (
              <Fragment key={c.id}>
                <tr
                  // The chevron is the keyboard and screen-reader control; the row is a mouse shortcut.
                  onClick={() => {
                    if (!window.getSelection()?.toString()) toggleOpen(c.id)
                  }}
                  className={`cursor-pointer align-top hover:bg-muted/50 ${open ? "" : "border-b"}`}
                >
                  <td className="p-0 pt-2">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`${open ? "Hide" : "Show"} evidence for ${c.description}`}
                      aria-expanded={open}
                      aria-controls={evidenceId}
                      onClick={(event) => {
                        event.stopPropagation()
                        toggleOpen(c.id)
                      }}
                    >
                      <ChevronRight
                        aria-hidden="true"
                        className={`size-4 transition-transform ${open ? "rotate-90" : ""}`}
                      />
                    </Button>
                  </td>
                  <td className="py-3 pr-1 pl-1">
                    <span
                      className={`flex items-center gap-1 text-xs ${className}`}
                    >
                      <Icon
                        role="img"
                        aria-label={label}
                        className={`size-4 shrink-0 ${className}`}
                      />
                      {label}
                    </span>
                  </td>
                  <td className="px-2 py-3">{c.description}</td>
                  <td className="px-2 py-3">
                    <Badge
                      variant={
                        c.importance === "required" ? "default" : "outline"
                      }
                      className={importanceBadgeClass[c.importance]}
                    >
                      {importanceLabel[c.importance]}
                    </Badge>
                  </td>
                </tr>
                <tr id={evidenceId} hidden={!open} className="border-b">
                  <td colSpan={4} className="bg-muted/30 px-4 pt-3 pb-4">
                    <CriterionEvidence criterion={c} onCite={onCite} />
                  </td>
                </tr>
              </Fragment>
            )
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="p-4 text-sm text-muted-foreground">
                No criteria match these filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

/** Reason, job quotes, cited resume lines and follow-up question of one criterion. */
function CriterionEvidence({
  criterion,
  onCite,
}: {
  criterion: CriterionResult
  onCite: (citation: ResumeCitation) => void
}) {
  const cited = new Set(criterion.resumeLines.map(({ id }) => id))
  return (
    // w-0 min-w-full: fill the spanning cell without feeding the evidence's content width into
    // automatic column sizing, which otherwise moves the summary columns when a row opens.
    <div className="w-0 min-w-full space-y-2">
      <p className="max-w-prose text-sm text-muted-foreground">
        {criterion.reason}
      </p>
      {criterion.jobQuotes.length > 0 && (
        <div aria-label="Job evidence" className="space-y-1 border-l-2 pl-3">
          <p className="text-xs font-medium text-muted-foreground">Job says</p>
          {criterion.jobQuotes.map((quote, index) => (
            <blockquote
              key={index}
              className="markdown-compact text-xs leading-5 text-foreground/80"
            >
              <MarkdownContent markdown={quote} />
            </blockquote>
          ))}
        </div>
      )}
      {criterion.resumeLines.length > 0 && (
        <ul aria-label="Resume evidence" className="space-y-1 border-l-2 pl-3">
          {criterion.resumeLines.map((line, index) => (
            <li
              key={`${line.id}:${index}`}
              className="flex gap-2 text-xs leading-5"
            >
              <Button
                variant="link"
                size="xs"
                aria-label={`Show ${line.id} in resume`}
                className="h-5 w-8 shrink-0 justify-start px-0 font-mono font-normal tracking-normal"
                onClick={() => onCite({ line: line.id, cited })}
              >
                {line.id}
              </Button>
              <div className="markdown-compact min-w-0 flex-1 text-foreground/80">
                <MarkdownContent
                  markdown={line.text ?? "Resume evidence unavailable"}
                />
              </div>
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
  )
}
