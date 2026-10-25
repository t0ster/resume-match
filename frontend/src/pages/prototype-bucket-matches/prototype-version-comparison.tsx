import { Check, FileText, Trophy } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table"
import { CriteriaSection } from "../dev-triage/ui/job-detail/criteria-section"
import { MatchMeter } from "../dev-triage/ui/shared/match-meter"
import { summarizeMatch } from "../dev-triage/model/match-summary"
import type { JobListEntry } from "../dev-triage/model/types"
import {
  prototypeJobs,
  prototypeResumes,
  prototypeBestVersionEvaluation,
  prototypeVersionEvaluation,
} from "./resume-matches-prototype-data"
import type {
  PrototypeResume,
  PrototypeResumeVersion,
} from "./resume-matches-prototype-data"

/** List metrics come from the selected resume's highest-scoring ready version. */
export function PrototypeResumeSummary({
  entry,
  resume,
}: {
  entry: JobListEntry
  resume: PrototypeResume
}) {
  const evaluation = prototypeBestVersionEvaluation(entry.job.id, resume)
  if (evaluation.status !== "ready")
    return (
      <span>
        {evaluation.status === "processing" ? "Matching…" : "Not evaluated"}
      </span>
    )
  return (
    <span className="relative z-10 inline-flex max-w-full items-center gap-2 overflow-x-auto text-[11px] whitespace-nowrap">
      <span className="font-semibold text-foreground">
        Score {evaluation.matchScore}%
      </span>
      <MatchMeter
        className="shrink-0 [&>span:first-child]:w-10"
        summary={summarizeMatch({ ...entry, match: evaluation.match })}
      />
      <span>CV {evaluation.cv}%</span>
      <span>Seniority {evaluation.seniority}%</span>
      {resume.versions.length > 1 && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                className="size-6 cursor-help rounded-sm border border-border bg-muted/50 text-foreground hover:border-foreground/30 hover:bg-muted focus-visible:ring-2"
                aria-label={`All metrics from the highest-scoring version: ${resume.title} · ${evaluation.version.title}. Score: ${evaluation.matchScore}%`}
              >
                <Trophy aria-hidden="true" className="size-3 text-amber-600" />
              </Button>
            }
          />
          <TooltipContent
            side="bottom"
            align="end"
            className="block w-64 rounded-md border bg-popover p-3 text-popover-foreground shadow-lg [&>[data-slot=tooltip-arrow]]:hidden"
          >
            <p className="mb-2 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
              Highest-scoring version
            </p>
            <div className="flex items-start gap-2">
              <FileText
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <div className="min-w-0">
                <p className="font-semibold">{resume.title}</p>
                <p className="mt-0.5 text-muted-foreground">
                  {evaluation.version.title}
                </p>
              </div>
            </div>
            <p className="mt-3 border-t pt-2 leading-relaxed text-muted-foreground">
              Score, criteria met, CV relevance and seniority fit all come from
              this version.
            </p>
          </TooltipContent>
        </Tooltip>
      )}
    </span>
  )
}

/** One resume's version comparison, followed by only the selected version's evidence. */
export function PrototypeVersionComparison({
  entry,
  resume,
  version,
  onResumeChange,
  onVersionChange,
}: {
  entry: JobListEntry
  resume: PrototypeResume
  version: PrototypeResumeVersion
  onResumeChange: (resume: PrototypeResume) => void
  onVersionChange: (version: PrototypeResumeVersion) => void
}) {
  const job = prototypeJobs.find((item) => item.id === entry.job.id)
  const evaluation = prototypeVersionEvaluation(entry.job.id, version.id)
  return (
    <section
      aria-label="Resume version comparison"
      className="space-y-5 [&_.font-mono]:text-muted-foreground"
    >
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Stars, pipeline stage, notes and labels are shared for this job across
          every resume.
          {job && ` Posting quality ${job.professionalism}% is also job-level.`}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Compare versions</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {resume.versions.length} versions · as of October 2026
            </p>
          </div>
          <Select
            items={prototypeResumes.map((item) => ({
              value: item.id,
              label: item.title,
            }))}
            value={resume.id}
            onValueChange={(id) => {
              const next = prototypeResumes.find((item) => item.id === id)
              if (next) onResumeChange(next)
            }}
          >
            <SelectTrigger
              aria-label="Resume to compare"
              className="max-w-full sm:w-52"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {prototypeResumes.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">
          Inspecting this job only. Changing this comparison never changes list
          scores, sorting or triage.
        </p>
        <p className="text-xs text-muted-foreground">
          Score combines the metrics into one ranking. Scores are mocked; the
          formula will be defined on the backend.
        </p>
      </div>
      {job && !job.resumeIds.includes(resume.id) && (
        <p className="border border-dashed p-3 text-xs text-muted-foreground">
          No versions of this resume have been evaluated for this job. The job
          stays in your shared list.
        </p>
      )}
      <div className="border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead>Match score</TableHead>
              <TableHead>Criteria met</TableHead>
              <TableHead>CV relevance</TableHead>
              <TableHead>Seniority fit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {resume.versions.map((item) => {
              const result = prototypeVersionEvaluation(entry.job.id, item.id)
              const selected = version.id === item.id
              const buttonClass =
                "h-auto px-0 py-1 text-xs font-normal tracking-normal normal-case"
              return (
                <TableRow
                  key={item.id}
                  className={selected ? "bg-sky-50 dark:bg-sky-950" : undefined}
                >
                  <TableCell>
                    <Button
                      variant="ghost"
                      aria-pressed={selected}
                      aria-label={`View ${item.title} version match`}
                      className={cn(buttonClass, "gap-2 text-left")}
                      onClick={() => onVersionChange(item)}
                    >
                      <FileText aria-hidden="true" />
                      <span>{item.title}</span>
                      {selected && (
                        <Check aria-hidden="true" className="text-sky-700" />
                      )}
                    </Button>
                  </TableCell>
                  {result.status === "ready" ? (
                    <>
                      <TableCell>
                        <Button
                          variant="ghost"
                          className={cn(buttonClass, "font-semibold")}
                          aria-label={`View ${item.title} version match score`}
                          onClick={() => onVersionChange(item)}
                        >
                          {result.matchScore}%
                        </Button>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          className={buttonClass}
                          aria-label={`View ${item.title} version criteria`}
                          onClick={() => onVersionChange(item)}
                        >
                          <MatchMeter
                            summary={summarizeMatch({
                              ...entry,
                              match: result.match,
                            })}
                          />
                        </Button>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          className={buttonClass}
                          aria-label={`View ${item.title} version CV score`}
                          onClick={() => onVersionChange(item)}
                        >
                          {result.cv}%
                        </Button>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          className={buttonClass}
                          aria-label={`View ${item.title} version seniority score`}
                          onClick={() => onVersionChange(item)}
                        >
                          {result.seniority}%
                        </Button>
                      </TableCell>
                    </>
                  ) : (
                    <TableCell
                      colSpan={4}
                      className="text-xs text-muted-foreground"
                    >
                      {result.status === "processing"
                        ? "Matching in progress…"
                        : "Not evaluated"}
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      <section
        aria-label={`Match details for ${version.title} version`}
        className="space-y-4"
      >
        <div className="border-b pb-3">
          <h3 className="text-sm font-semibold">
            {resume.title} · {version.title}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {version.description}. Evidence and questions below belong only to
            this version.
          </p>
        </div>
        {evaluation.status === "ready" ? (
          <CriteriaSection
            entry={{ ...entry, match: evaluation.match }}
            bucket={{
              id: resume.id,
              title: `${version.title} version`,
              original: version,
            }}
            evidenceLabel="Version evidence"
          />
        ) : (
          <div className="border border-dashed p-6 text-center">
            <h4 className="text-sm font-medium">
              {evaluation.status === "processing"
                ? "Matching in progress"
                : "No match yet"}
            </h4>
            <p className="mt-2 text-sm text-muted-foreground">
              No scores or evidence from another version are shown.
            </p>
            <p className="mt-3 text-xs text-muted-foreground">
              Mock state only · no matching is started
            </p>
          </div>
        )}
      </section>
    </section>
  )
}
