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
import type { Fit, JobSummary } from "@repo/backend/api/client"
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
import { matchJob } from "#features/handjob/api/handjob.functions"
import {
  fitQueryOptions,
  jobsQueryOptions,
} from "#features/handjob/api/handjob.queries"
import {
  resumeQueryOptions,
  resumesQueryOptions,
} from "#features/profile/api/profile.queries"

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

/**
 * Development page for job matching: pick one of the development user's resumes and a stored job,
 * start a match, and watch the fit until its criterion matches are ready.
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
        fitQueryOptions(data.candidateId, data.jobId)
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
        <FitPanel
          key={`${candidateId}|${job.id}`}
          candidateId={candidateId}
          job={job}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Pick a resume and a job to see their fit.
        </p>
      )}
    </main>
  )
}

/** One fit's match status and criterion matches, with resume evidence lines; polls while processing. */
function FitPanel({
  candidateId,
  job,
}: {
  candidateId: string
  job: JobSummary
}) {
  const fit = useQuery(fitQueryOptions(candidateId, job.id))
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
          {fit.data && <MatchStatus status={fit.data.matchStatus} />}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{job.id}</p>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {fit.isPending ? (
          <p className="text-muted-foreground">Loading fit…</p>
        ) : fit.error ? (
          <p role="alert" className="text-red-700 dark:text-red-300">
            {fit.error.message}
          </p>
        ) : !fit.data ? (
          <p className="text-muted-foreground">Not matched yet.</p>
        ) : (
          <FitMatches fit={fit.data} lines={lines} />
        )}
      </CardContent>
    </Card>
  )
}

function MatchStatus({ status }: { status: Fit["matchStatus"] }) {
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

function FitMatches({
  fit,
  lines,
}: {
  fit: Fit
  lines: ReadonlyMap<string, string>
}) {
  if (!fit.criterionMatches) {
    return (
      <p className="text-muted-foreground">
        {fit.criterions
          ? "Matching…"
          : "Waiting for the job's criteria to be extracted…"}
      </p>
    )
  }
  const criterions = new Map(
    fit.criterions?.map((criterion) => [criterion.id, criterion])
  )
  const count = (assessment: keyof typeof assessmentLabels) =>
    fit.criterionMatches?.filter((match) => match.assessment === assessment)
      .length ?? 0

  return (
    <>
      <p className="text-muted-foreground">
        {count("met")} met · {count("not_met")} not met · {count("unknown")}{" "}
        unknown · {fit.criterionMatches.length} criteria
        {fit.matchStatus === "processing" && " · re-matching, showing previous"}
      </p>
      <ol className="space-y-4">
        {fit.criterionMatches.map((match) => {
          const criterion = criterions.get(match.criterionId)
          return (
            <li key={match.criterionId} className="space-y-1.5 border-t pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-xs font-medium",
                    assessmentStyles[match.assessment]
                  )}
                >
                  {assessmentLabels[match.assessment]}
                </span>
                <span className="font-medium">
                  {criterion?.description ?? match.criterionId}
                </span>
                {criterion && (
                  <span className="text-xs text-muted-foreground">
                    {criterion.importance}
                  </span>
                )}
              </div>
              <p>{match.reason}</p>
              {match.followUpQuestion && (
                <p className="text-muted-foreground">
                  Ask: {match.followUpQuestion}
                </p>
              )}
              {match.candidateEvidenceIds.length > 0 && (
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {match.candidateEvidenceIds.map((id) => (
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
