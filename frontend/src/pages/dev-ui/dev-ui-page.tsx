import { useEffect, useState } from "react"
import {
  useMutation,
  useIsMutating,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { cn } from "cn"
import { BriefcaseBusiness, LoaderCircle } from "lucide-react"
import { DateTime } from "effect"
import type { Match } from "@repo/backend/handjob/schema"
import type { JobSummary } from "@repo/backend/job-processing/schema"
import { Button } from "#components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "#components/ui/combobox"
import { Field, FieldLabel } from "#components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import {
  matchQueryOptions,
  jobEntriesQueryOptions,
  jobsQueryOptions,
  jobActionMutationKey,
} from "#pages/dev-ui/api/handjob.queries.ts"
import { recomputeMatch } from "#pages/dev-ui/api/handjob.functions.ts"
import { JobEntriesPanel } from "#pages/dev-ui/job-entries-panel"
import { ImportJobsPanel } from "#pages/dev-ui/import-jobs-panel"
import { PrepareJobPanel } from "#pages/dev-ui/prepare-job-panel"
import { resumesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import { MarkdownContent } from "#components/ui/markdown-content"

const assessmentLabels = {
  met: "Met",
  not_met: "Not met",
  unknown: "Unknown",
} as const

const assessmentStyles = {
  met: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  not_met: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
  unknown: "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-200",
} as const

/** "YYYY-MM" as e.g. "Oct 2026"; months carry no time zone. */
function monthLabel(month: string) {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
}

/** The current month as "YYYY-MM", UTC, as the backend matches. */
function currentMonth() {
  return DateTime.formatIso(DateTime.nowUnsafe()).slice(0, 7)
}

/**
 * Development page for job lists and matches: pick one of the development user's resumes,
 * see its job list, and view a job's match, polled while processing.
 */
export function DevUiPage() {
  const { data: resumes } = useSuspenseQuery(resumesQueryOptions)
  const { data: jobs } = useSuspenseQuery(jobsQueryOptions)
  const [resumeId, setResumeId] = useState(() => resumes.at(0)?.id ?? "")
  const [job, setJob] = useState<JobSummary | null>(null)
  // Keep failed and unsaved notes when selecting another job or resume within this page.
  const [noteDrafts, setNoteDrafts] = useState<
    Record<string, string | undefined>
  >({})
  const noteDraftKey = JSON.stringify([resumeId, job?.id ?? ""])
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  const resume = resumes.find((item) => item.id === resumeId)

  return (
    <main className="mx-auto min-h-svh max-w-5xl px-5 py-10 sm:px-10 sm:py-16">
      <header className="mb-10 space-y-4 border-b pb-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase">
          <BriefcaseBusiness className="size-4" aria-hidden="true" />
          Resume match / Handjob
        </div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Job list and matches
        </h1>
      </header>

      <ImportJobsPanel />

      <PrepareJobPanel />

      <div className="mb-8 grid items-end gap-4 sm:grid-cols-[220px_minmax(0,1fr)]">
        <Field>
          <FieldLabel id="handjob-resume-label">Resume</FieldLabel>
          <Select
            disabled={writing}
            items={resumes.map((item) => ({
              value: item.id,
              label: `${item.title}${item.status === "processing" ? " (processing)" : ""}`,
            }))}
            value={resumeId}
            onValueChange={(value) => value && setResumeId(value)}
          >
            <SelectTrigger
              aria-labelledby="handjob-resume-label"
              className="w-full"
            >
              <SelectValue placeholder="No resumes" />
            </SelectTrigger>
            <SelectContent>
              {resumes.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.title}
                  {item.status === "processing" && " (processing)"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel id="handjob-job-label" htmlFor="handjob-job">
            Job ({jobs.length})
          </FieldLabel>
          <Combobox
            disabled={writing}
            modal={false}
            items={jobs}
            value={job}
            onValueChange={setJob}
            itemToStringLabel={(item) =>
              `${item.title} · ${item.company} · ${item.id}`
            }
            itemToStringValue={(item) => item.id}
          >
            <ComboboxInput
              disabled={writing}
              id="handjob-job"
              aria-labelledby="handjob-job-label"
              placeholder="Search jobs by title, company or ID…"
              className="w-full"
              showClear
            />
            <ComboboxContent role="region" aria-label="Job search results">
              <ComboboxEmpty>No jobs found.</ComboboxEmpty>
              <ComboboxList aria-label="Jobs">
                {(item: JobSummary) => (
                  <ComboboxItem key={item.id} value={item}>
                    <span className="truncate">
                      {item.title}{" "}
                      <span className="text-muted-foreground">
                        · {item.company} · {item.id}
                      </span>
                    </span>
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </Field>
      </div>

      {resume && (
        <JobEntriesPanel
          key={resume.id}
          resumeId={resume.id}
          selectedJobId={job?.id}
          onSelect={setJob}
          noteDraft={noteDrafts[noteDraftKey]}
          onNoteDraftChange={(draft) =>
            setNoteDrafts((current) => ({ ...current, [noteDraftKey]: draft }))
          }
        />
      )}

      {resume && job ? (
        <MatchPanel
          key={`${resume.id}|${job.id}`}
          resumeId={resume.id}
          job={job}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Pick a resume and a job to see their match.
        </p>
      )}
    </main>
  )
}

/**
 * One match of a resume: status and criterion assessments, with resume
 * evidence lines; polls while processing. "Match job" matches the job against
 * only the selected resume again, replacing stored results.
 */
function MatchPanel({ resumeId, job }: { resumeId: string; job: JobSummary }) {
  const queryClient = useQueryClient()
  const [startedAt, setStartedAt] = useState<number>()
  const match = useQuery(matchQueryOptions(resumeId, job.id, startedAt))
  const matchMutation = useMutation({
    mutationFn: () => recomputeMatch({ data: { resumeId, jobId: job.id } }),
    onSuccess: () => setStartedAt(Date.now()),
  })

  // The job list shows match status too; refresh it whenever this match's status changes.
  const status = match.data?.status
  useEffect(() => {
    if (startedAt === undefined) return
    void queryClient.invalidateQueries({
      queryKey: jobEntriesQueryOptions().queryKey,
    })
  }, [status, startedAt, resumeId, queryClient])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-3">
          <span>
            {job.title} · {job.company}
          </span>
          {match.data && <MatchStatus status={match.data.status} />}
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            disabled={matchMutation.isPending || status === "processing"}
            onClick={() => matchMutation.mutate()}
          >
            {matchMutation.isPending && (
              <LoaderCircle
                className="size-4 animate-spin"
                aria-hidden="true"
              />
            )}
            Match job
          </Button>
        </CardTitle>
        <p className="text-xs text-muted-foreground">{job.id}</p>
        {matchMutation.error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {matchMutation.error.message}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {match.isPending ? (
          <p className="text-muted-foreground">Loading match…</p>
        ) : match.error ? (
          <p role="alert" className="text-red-700 dark:text-red-300">
            {match.error.message}
          </p>
        ) : !match.data ? (
          <p className="text-muted-foreground">Not matched yet.</p>
        ) : (
          <MatchCriteria match={match.data} />
        )}
      </CardContent>
    </Card>
  )
}

const matchStatusLabels: Record<Match["status"], string> = {
  processing: "Processing",
  ready: "Ready",
  failed: "Failed",
}

function MatchStatus({ status }: { status: Match["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
        status === "ready" &&
          "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
        status === "processing" &&
          "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
        status === "failed" &&
          "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200"
      )}
    >
      {status === "processing" && (
        <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
      )}
      {matchStatusLabels[status]}
    </span>
  )
}

function MatchCriteria({ match }: { match: Match }) {
  if (!match.criterionAssessments) {
    if (match.status === "failed") {
      return (
        <p role="alert" className="text-red-700 dark:text-red-300">
          Matching failed. Use “Match job” to retry.
        </p>
      )
    }
    return (
      <p className="text-muted-foreground">
        {match.criterions
          ? "Matching…"
          : "Waiting for the job's criteria to be extracted…"}
      </p>
    )
  }
  const count = (assessment: keyof typeof assessmentLabels) =>
    match.criterionAssessments?.filter((item) => item.assessment === assessment)
      .length ?? 0

  return (
    <>
      <p className="text-muted-foreground">
        {count("met")} met · {count("not_met")} not met · {count("unknown")}{" "}
        unknown · {match.criterionAssessments.length} criteria
        {match.asOf && ` · as of ${monthLabel(match.asOf)}`}
      </p>
      {match.asOf && match.asOf < currentMonth() && (
        <p className="text-amber-700 dark:text-amber-300">
          Matched in an earlier month: durations of current roles have grown
          since.
        </p>
      )}
      <ol className="space-y-4">
        {match.criterionAssessments.map((item) => {
          const criterion = match.criterions?.[item.criterionId]
          return (
            <li key={item.criterionId} className="space-y-1.5 border-t pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-xs font-medium",
                    assessmentStyles[item.assessment]
                  )}
                >
                  {assessmentLabels[item.assessment]}
                </span>
                <span className="font-medium">
                  {criterion?.description ??
                    `Criterion unavailable (${item.criterionId})`}
                </span>
                {criterion && (
                  <span className="text-xs text-muted-foreground">
                    {criterion.importance}
                  </span>
                )}
              </div>
              {criterion && criterion.evidenceIds.length > 0 && (
                <ul
                  className="space-y-0.5 text-xs text-muted-foreground"
                  aria-label="Job evidence"
                >
                  {criterion.evidenceIds.map((id) => (
                    <li key={id} className="flex gap-1">
                      <span className="font-mono">{id}</span>
                      <div className="markdown-compact min-w-0 flex-1">
                        <MarkdownContent
                          markdown={
                            Object.hasOwn(match.jobEvidence, id)
                              ? match.jobEvidence[id].quote
                              : "Job evidence unavailable."
                          }
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p>{item.reason}</p>
              {item.followUpQuestion && (
                <p className="text-muted-foreground">
                  Ask: {item.followUpQuestion}
                </p>
              )}
              {item.resumeEvidenceIds.length > 0 && (
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {item.resumeEvidenceIds.map((id) => (
                    <li key={id} className="flex gap-1">
                      <span className="font-mono">{id}</span>
                      <div className="markdown-compact min-w-0 flex-1">
                        <MarkdownContent
                          markdown={
                            Object.hasOwn(match.resumeEvidence, id)
                              ? match.resumeEvidence[id].text
                              : "Resume evidence unavailable."
                          }
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ol>
    </>
  )
}
