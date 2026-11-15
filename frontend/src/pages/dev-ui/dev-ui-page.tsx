import { useState } from "react"
import {
  useIsMutating,
  useQuery,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { cn } from "cn"
import { BriefcaseBusiness, LoaderCircle } from "lucide-react"
import { DateTime } from "effect"
import type { ResumeMatch } from "@repo/backend/job-list/schema"
import type { StoredPosting } from "@repo/backend/postings/schema"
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
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import {
  matchQueryOptions,
  jobsQueryOptions,
  jobActionMutationKey,
} from "#pages/dev-ui/api/jobs.queries.ts"
import { JobEntriesPanel } from "#pages/dev-ui/job-entries-panel"
import { ImportJobsPanel } from "#pages/dev-ui/import-jobs-panel"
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
  const [job, setJob] = useState<SelectedJob | null>(null)
  // Keep failed and unsaved notes when selecting another job or resume within this page.
  const [noteDrafts, setNoteDrafts] = useState<
    Record<string, string | undefined>
  >({})
  const noteDraftKey = JSON.stringify([resumeId, job?.jobId ?? ""])
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  const resume = resumes.find((item) => item.id === resumeId)

  return (
    <main className="mx-auto min-h-svh max-w-5xl px-5 py-10 sm:px-10 sm:py-16">
      <header className="mb-10 space-y-4 border-b pb-8">
        <div className="flex items-center gap-2 text-xs font-medium">
          <BriefcaseBusiness className="size-4" aria-hidden="true" />
          Resume match / Jobs
        </div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Job list and matches
        </h1>
      </header>

      <ImportJobsPanel />

      <div className="mb-8 grid items-end gap-4 sm:grid-cols-[220px_minmax(0,1fr)]">
        <Field>
          <FieldLabel id="dev-ui-resume-label">Resume</FieldLabel>
          <Select
            disabled={writing}
            items={resumes.map((item) => ({
              value: item.id,
              label: `${item.title}${item.status === "processing" ? " (processing)" : ""}`,
            }))}
            value={resumeId}
            onValueChange={(value) => {
              if (!value) return
              setResumeId(value)
              // The stored version belongs to the previous resume.
              setJob(
                (current) =>
                  current && { ...current, resumeVersionId: undefined }
              )
            }}
          >
            <SelectTrigger
              aria-labelledby="dev-ui-resume-label"
              className="w-full"
            >
              <SelectValue placeholder="No resumes" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {resumes.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.title}
                    {item.status === "processing" && " (processing)"}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel id="dev-ui-job-label" htmlFor="dev-ui-job">
            Job ({jobs.length})
          </FieldLabel>
          <Combobox
            disabled={writing}
            modal={false}
            items={jobs}
            value={jobs.find((item) => item.jobId === job?.jobId) ?? null}
            onValueChange={setJob}
            itemToStringLabel={(item) =>
              `${item.posting.title} · ${item.posting.company} · ${item.jobId}`
            }
            itemToStringValue={(item) => item.jobId}
          >
            <ComboboxInput
              disabled={writing}
              id="dev-ui-job"
              aria-labelledby="dev-ui-job-label"
              placeholder="Search jobs by title, company or ID…"
              className="w-full"
              showClear
            />
            <ComboboxContent role="region" aria-label="Job search results">
              <ComboboxEmpty>No jobs found.</ComboboxEmpty>
              <ComboboxList aria-label="Jobs">
                {(item: StoredPosting) => (
                  <ComboboxItem key={item.jobId} value={item}>
                    <span className="truncate">
                      {item.posting.title}{" "}
                      <span className="text-muted-foreground">
                        · {item.posting.company} · {item.jobId}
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
          selectedJobId={job?.jobId}
          onSelect={({ jobId, posting, matches }) =>
            setJob({
              jobId,
              resumeVersionId: matches.find(
                (match) => match.resumeId === resume.id
              )?.resumeVersionId,
              posting: { title: posting.title, company: posting.company },
            })
          }
          noteDraft={noteDrafts[noteDraftKey]}
          onNoteDraftChange={(draft) =>
            setNoteDrafts((current) => ({ ...current, [noteDraftKey]: draft }))
          }
        />
      )}

      {resume && job ? (
        <MatchPanel
          key={`${resume.id}|${job.jobId}`}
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

/** The selected job: a latest stored posting, or a job list entry's job. */
type SelectedJob = {
  jobId: StoredPosting["jobId"]
  posting: Pick<StoredPosting["posting"], "title" | "company">
  /** The row's best version of the resume; undefined: its original. */
  resumeVersionId?: string
}

/**
 * One match of a resume: status and criterion assessments, with resume
 * evidence lines; polls while processing.
 */
function MatchPanel({ resumeId, job }: { resumeId: string; job: SelectedJob }) {
  const match = useQuery(
    matchQueryOptions(job.resumeVersionId ?? resumeId, job.jobId)
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-3">
          <span>
            {job.posting.title} · {job.posting.company}
          </span>
          {match.data && <MatchStatus status={match.data.assessmentStatus} />}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{job.jobId}</p>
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

const matchStatusLabels: Record<
  NonNullable<ResumeMatch["assessmentStatus"]>,
  string
> = {
  processing: "Processing",
  ready: "Ready",
  failed: "Failed",
}

function MatchStatus({ status }: { status: ResumeMatch["assessmentStatus"] }) {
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
      {status === null ? "Not assessed" : matchStatusLabels[status]}
    </span>
  )
}

function MatchCriteria({ match }: { match: ResumeMatch }) {
  if (!match.criterionAssessments) {
    if (match.assessmentStatus === "failed") {
      return (
        <p role="alert" className="text-red-700 dark:text-red-300">
          Matching failed.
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
