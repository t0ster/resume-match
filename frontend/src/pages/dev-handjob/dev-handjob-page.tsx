import { useState } from "react"
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { BriefcaseBusiness, LoaderCircle } from "lucide-react"
import type { Match, JobSummary } from "@repo/backend/api/client"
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
import { matchJob } from "#pages/dev-handjob/api/handjob.functions.ts"
import {
  matchQueryOptions,
  jobsQueryOptions,
} from "#pages/dev-handjob/api/handjob.queries.ts"
import {
  resumeQueryOptions,
  resumesQueryOptions,
} from "#pages/dev-profile/api/profile.queries.ts"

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
  return new Date().toISOString().slice(0, 7)
}

/**
 * Development page for job matching: pick one of the development user's resumes and a stored job,
 * start a match, and watch it until its criterion assessments are ready.
 */
export function DevHandjobPage() {
  const { data: resumes } = useSuspenseQuery(resumesQueryOptions)
  const { data: jobs } = useSuspenseQuery(jobsQueryOptions)
  const hydrated = useHydrated()
  const queryClient = useQueryClient()
  const startMatch = useServerFn(matchJob)
  const [candidateId, setCandidateId] = useState(
    () => resumes.at(0)?.metadata.id ?? ""
  )
  const [job, setJob] = useState<JobSummary | null>(null)

  const match = useMutation({
    mutationFn: (data: { candidateId: string; jobId: string }) =>
      startMatch({ data }),
    onSuccess: (_result, data) =>
      queryClient.invalidateQueries(
        matchQueryOptions(data.candidateId, data.jobId)
      ),
  })

  return (
    <main className="mx-auto min-h-svh max-w-5xl px-5 py-10 sm:px-10 sm:py-16">
      <header className="mb-10 space-y-4 border-b pb-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase">
          <BriefcaseBusiness className="size-4" aria-hidden="true" />
          Resume match / Handjob
        </div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Match a job
        </h1>
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">
          Matching runs in the background and waits until the resume is ready
          and the job has criteria.
        </p>
      </header>

      <form
        className="mb-8 grid items-end gap-4 sm:grid-cols-[220px_minmax(0,1fr)_auto]"
        onSubmit={(event) => {
          event.preventDefault()
          if (candidateId && job) match.mutate({ candidateId, jobId: job.id })
        }}
      >
        <Field>
          <FieldLabel id="handjob-resume-label">Resume</FieldLabel>
          <Select
            items={resumes.map((resume) => ({
              value: resume.metadata.id,
              label: `${resume.title}${resume.status === "processing" ? " (processing)" : ""}`,
            }))}
            value={candidateId}
            onValueChange={(value) => value && setCandidateId(value)}
          >
            <SelectTrigger
              aria-labelledby="handjob-resume-label"
              className="w-full"
            >
              <SelectValue placeholder="No resumes" />
            </SelectTrigger>
            <SelectContent>
              {resumes.map((resume) => (
                <SelectItem key={resume.metadata.id} value={resume.metadata.id}>
                  {resume.title}
                  {resume.status === "processing" && " (processing)"}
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
        <Button
          type="submit"
          disabled={!hydrated || !candidateId || !job || match.isPending}
        >
          {match.isPending && (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          )}
          Match
        </Button>
      </form>

      {match.error && (
        <p role="alert" className="mb-6 text-sm text-red-700 dark:text-red-300">
          {match.error.message}
        </p>
      )}

      {candidateId && job ? (
        <MatchPanel
          key={`${candidateId}|${job.id}`}
          candidateId={candidateId}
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

/** One match's status and criterion assessments, with resume evidence lines; polls while processing. */
function MatchPanel({
  candidateId,
  job,
}: {
  candidateId: string
  job: JobSummary
}) {
  const match = useQuery(matchQueryOptions(candidateId, job.id))
  const resume = useQuery(resumeQueryOptions(candidateId))
  const lines = new Map(
    resume.data?.status === "ready"
      ? resume.data.structured.lines.map((line) => [line.id, line.text])
      : []
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-3">
          <span>
            {job.title} · {job.company}
          </span>
          {match.data && <MatchStatus status={match.data.status} />}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{job.id}</p>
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
          <MatchCriteria match={match.data} lines={lines} />
        )}
      </CardContent>
    </Card>
  )
}

function MatchStatus({ status }: { status: Match["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
        status === "ready"
          ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
          : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
      )}
    >
      {status === "processing" && (
        <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
      )}
      {status === "ready" ? "Ready" : "Processing"}
    </span>
  )
}

function MatchCriteria({
  match,
  lines,
}: {
  match: Match
  lines: ReadonlyMap<string, string>
}) {
  if (!match.criterionAssessments) {
    return (
      <p className="text-muted-foreground">
        {match.criterions
          ? "Matching…"
          : "Waiting for the job's criteria to be extracted…"}
      </p>
    )
  }
  const criterions = new Map(
    match.criterions?.map((criterion) => [criterion.id, criterion])
  )
  const count = (assessment: keyof typeof assessmentLabels) =>
    match.criterionAssessments?.filter((item) => item.assessment === assessment)
      .length ?? 0

  return (
    <>
      <p className="text-muted-foreground">
        {count("met")} met · {count("not_met")} not met · {count("unknown")}{" "}
        unknown · {match.criterionAssessments.length} criteria
        {match.asOf && ` · as of ${monthLabel(match.asOf)}`}
        {match.status === "processing" && " · re-matching, showing previous"}
      </p>
      {match.asOf && match.asOf < currentMonth() && (
        <p className="text-amber-700 dark:text-amber-300">
          Matched in an earlier month: durations of current roles have grown
          since. Match again to update.
        </p>
      )}
      <ol className="space-y-4">
        {match.criterionAssessments.map((item) => {
          const criterion = criterions.get(item.criterionId)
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
                  {criterion?.description ?? item.criterionId}
                </span>
                {criterion && (
                  <span className="text-xs text-muted-foreground">
                    {criterion.importance}
                  </span>
                )}
              </div>
              <p>{item.reason}</p>
              {item.followUpQuestion && (
                <p className="text-muted-foreground">
                  Ask: {item.followUpQuestion}
                </p>
              )}
              {item.candidateEvidenceIds.length > 0 && (
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {item.candidateEvidenceIds.map((id) => (
                    <li key={id}>
                      <span className="font-mono">{id}</span>{" "}
                      {lines.get(id) ?? ""}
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
