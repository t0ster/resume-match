import { Button } from "#components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import { cn } from "cn"
import { summarizeMatch } from "../dev-triage/model/match-summary"
import type { JobListEntry } from "../dev-triage/model/types"
import {
  prototypeBestResumeEvaluation,
  prototypeBestVersionEvaluation,
} from "./resume-matches-prototype-data"
import type { PrototypeResume } from "./resume-matches-prototype-data"
import { PrototypeResumeSummary } from "./prototype-version-comparison"

/** Score chips across resumes; full metrics when the sidebar scopes to one resume. */
export function PrototypeScopeSummary({
  entry,
  resumes,
  onInspect,
}: {
  entry: JobListEntry
  resumes: ReadonlyArray<PrototypeResume>
  onInspect: (resume: PrototypeResume) => void
}) {
  const best = prototypeBestResumeEvaluation(entry.job.id, resumes)
  if (resumes.length === 1 && resumes[0])
    return <PrototypeResumeSummary entry={entry} resume={resumes[0]} />
  return (
    <span className="relative z-10 flex w-full gap-1.5 overflow-x-auto py-0.5">
      {resumes.map((resume) => {
        const evaluation = prototypeBestVersionEvaluation(entry.job.id, resume)
        const summary =
          evaluation.status === "ready"
            ? summarizeMatch({ ...entry, match: evaluation.match })
            : null
        const winner = best.status === "ready" && best.resume.id === resume.id
        const stateLabel =
          evaluation.status === "processing" ? "Matching…" : "Not evaluated"
        return (
          <Tooltip key={resume.id}>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  onClick={() => onInspect(resume)}
                  aria-label={`Compare ${resume.title} for ${entry.job.company}: ${
                    evaluation.status === "ready"
                      ? `score ${evaluation.matchScore}%${winner ? ", best resume" : ""}`
                      : stateLabel
                  }`}
                  className={cn(
                    "h-7 shrink-0 gap-1 rounded-sm border bg-background px-1.5 text-[10px] font-normal tracking-normal normal-case",
                    winner && "border-amber-500/50"
                  )}
                >
                  <span className="truncate font-medium underline decoration-dotted underline-offset-4">
                    {resume.shortTitle}
                  </span>
                  {evaluation.status === "ready" ? (
                    <span className="inline-flex items-center justify-end gap-1 font-semibold tabular-nums">
                      {evaluation.matchScore}%
                    </span>
                  ) : (
                    <span className="text-muted-foreground">{stateLabel}</span>
                  )}
                </Button>
              }
            />
            <TooltipContent
              side="bottom"
              align="start"
              className="block w-64 rounded-md border bg-popover p-3 text-popover-foreground shadow-lg [&>[data-slot=tooltip-arrow]]:hidden"
            >
              <p className="font-semibold">{resume.title}</p>
              {evaluation.status === "ready" ? (
                <>
                  <p className="mt-0.5 text-muted-foreground">
                    {evaluation.version.title} · best version
                  </p>
                  <dl className="mt-2 grid grid-cols-2 gap-1 border-t pt-2 tabular-nums">
                    <dt>Match score</dt>
                    <dd className="text-right">{evaluation.matchScore}%</dd>
                    <dt>Criteria met</dt>
                    <dd className="text-right">
                      {summary && `${summary.met}/${summary.total}`}
                    </dd>
                    <dt>CV relevance</dt>
                    <dd className="text-right">{evaluation.cv}%</dd>
                    <dt>Seniority fit</dt>
                    <dd className="text-right">{evaluation.seniority}%</dd>
                  </dl>
                </>
              ) : (
                <p className="mt-1 text-muted-foreground">{stateLabel}</p>
              )}
              <p className="mt-2 text-muted-foreground">
                Click to inspect this resume.
              </p>
            </TooltipContent>
          </Tooltip>
        )
      })}
    </span>
  )
}
