import { Check, FilePenLine } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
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
import { VersionScope } from "./version-scope"

/**
 * The inspected resume's versions against this job, one row each; picking a row shows only that
 * version's match below. Non-matchable versions are listed too, without scores: never matched.
 * Never changes list scores, sorting or triage.
 */
export function VersionComparison({
  resume,
  versionMatches,
  selectedVersionId,
  onSelect,
  canCreate,
  onNewVersion,
}: {
  resume: ResumePickerItem
  /** The job's version matches; versions without one show as not evaluated. */
  versionMatches: ReadonlyArray<ResumeMatchItem>
  selectedVersionId: string
  onSelect: (resumeVersionId: string) => void
  canCreate: boolean
  onNewVersion: () => void
}) {
  const selected = resume.versions.find(
    (version) => version.id === selectedVersionId
  )
  const original = resume.versions.find((version) => version.parentId === null)
  return (
    <section aria-labelledby="compare-versions-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 id="compare-versions-heading" className="text-sm font-semibold">
          Compare versions
        </h3>
        <Button
          variant="outline"
          size="sm"
          disabled={!canCreate}
          onClick={onNewVersion}
        >
          <FilePenLine aria-hidden="true" />
          New version
        </Button>
      </div>
      {/* Labels and titles wrap so the table fits a narrow job column without scrolling. */}
      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="whitespace-normal">Version</TableHead>
              <TableHead className="whitespace-normal">Criteria met</TableHead>
              <TableHead className="whitespace-normal">
                {rowScoreLabels.cvRelevance.name}
              </TableHead>
              <TableHead className="whitespace-normal">
                {rowScoreLabels.seniorityFit.name}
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
                  <TableCell className="whitespace-normal">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-pressed={isSelected}
                      aria-label={`Show ${version.title} version match`}
                      className="h-auto gap-2 px-1 py-1 text-left font-normal whitespace-normal focus-visible:ring-2"
                      onClick={(event) => {
                        event.stopPropagation()
                        onSelect(version.id)
                      }}
                    >
                      <VersionScope
                        scope={version.matchingScope}
                        nonMatchable={version.nonMatchable}
                        matchingStopped={version.matchingStopped}
                        inButton
                      />
                      <span>{version.title}</span>
                      {isSelected && (
                        <Check aria-hidden="true" className="text-sky-700" />
                      )}
                    </Button>
                  </TableCell>
                  {!match && version.nonMatchable ? (
                    <TableCell
                      colSpan={3}
                      className="text-xs text-muted-foreground"
                    >
                      {version.matchingStopped
                        ? "Matching stopped"
                        : "Not matched · export only"}
                    </TableCell>
                  ) : match ? (
                    <>
                      <TableCell>
                        <MatchMeter match={match.match} className="flex-wrap" />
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
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      {selected && (
        <div className="border-b pb-3">
          <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
            <VersionScope
              scope={selected.matchingScope}
              nonMatchable={selected.nonMatchable}
              matchingStopped={selected.matchingStopped}
            />
            <span
              className="truncate"
              title={`${resume.title} · ${selected.title}`}
            >
              {resume.title} · {selected.title}
            </span>
          </p>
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
