import type { ReactNode } from "react"
import { Check, FileText } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { CopyButton } from "#components/ui/copy-button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table"
import { percentLabel, rowScoreLabels } from "../../model/display"
import { longDate } from "../../model/format"
import type { ResumeMatchItem, ResumePickerItem } from "../../model/types"
import { MatchMeter } from "../shared/match-meter"

/**
 * The inspected resume's versions against this job, one row each; picking a row shows only that
 * version's match below. Never changes list scores, sorting or triage.
 */
export function VersionComparison({
  resume,
  versionMatches,
  selectedVersionId,
  onSelect,
  openResume,
}: {
  resume: ResumePickerItem
  /** The job's version matches; versions without one show as not evaluated. */
  versionMatches: ReadonlyArray<ResumeMatchItem>
  selectedVersionId: string
  onSelect: (resumeVersionId: string) => void
  /** The selected version's resume preview opener, beside its heading. */
  openResume: ReactNode
}) {
  const selected = resume.versions.find(
    (version) => version.id === selectedVersionId
  )
  const original = resume.versions.find((version) => version.parentId === null)
  return (
    <section aria-labelledby="compare-versions-heading" className="space-y-3">
      <h3 id="compare-versions-heading" className="text-sm font-semibold">
        Compare versions
      </h3>
      <div className="border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead>Criteria met</TableHead>
              <TableHead>{rowScoreLabels.cvRelevance.name}</TableHead>
              <TableHead>{rowScoreLabels.seniorityFit.name}</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {resume.versions.map((version) => {
              const match = versionMatches.find(
                (item) => item.resumeVersionId === version.id
              )
              const isSelected = version.id === selectedVersionId
              return (
                <TableRow
                  key={version.id}
                  data-state={isSelected ? "selected" : undefined}
                  className={cn(
                    "cursor-pointer",
                    isSelected && "bg-sky-50 dark:bg-sky-950"
                  )}
                  onClick={() => onSelect(version.id)}
                >
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-pressed={isSelected}
                      aria-label={`Show ${version.title} version match`}
                      className="h-auto gap-2 px-1 py-1 text-left font-normal focus-visible:ring-2"
                      onClick={(event) => {
                        event.stopPropagation()
                        onSelect(version.id)
                      }}
                    >
                      <FileText aria-hidden="true" />
                      <span>{version.title}</span>
                      {isSelected && (
                        <Check aria-hidden="true" className="text-sky-700" />
                      )}
                    </Button>
                  </TableCell>
                  {match ? (
                    <>
                      <TableCell>
                        <MatchMeter match={match.match} />
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {match.scores.cvRelevance === undefined
                          ? "—"
                          : percentLabel(match.scores.cvRelevance)}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {match.scores.seniorityFit === undefined
                          ? "—"
                          : percentLabel(match.scores.seniorityFit)}
                      </TableCell>
                    </>
                  ) : (
                    <TableCell
                      colSpan={3}
                      className="text-xs text-muted-foreground"
                    >
                      {version.status === "processing"
                        ? "Matching pending…"
                        : version.status === "failed"
                          ? "Version failed; not evaluated"
                          : "Not evaluated yet"}
                    </TableCell>
                  )}
                  <TableCell className="text-right">
                    <CopyButton value={version.id} label="Copy version ID" />
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      {selected && (
        <div className="border-b pb-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">
              {resume.title} · {selected.title}
            </p>
            {openResume}
          </div>
          {selected.parentId !== null && (
            <p className="mt-1 text-xs text-muted-foreground">
              Derived from {original?.title ?? "Original"} ·{" "}
              {longDate(selected.createdAt)}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
