import { useState } from "react"
import { BriefcaseBusiness, Check, FileText, Search } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { Input } from "#components/ui/input"
import { PrototypeSwitcher } from "#components/ui/prototype-switcher"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table"
import { CriteriaSection } from "../dev-triage/ui/job-detail/criteria-section"
import { JobHeader } from "../dev-triage/ui/job-detail/job-header"
import { MatchMeter } from "../dev-triage/ui/shared/match-meter"
import { summarizeMatch } from "../dev-triage/model/match-summary"
import type { Job, JobListEntry, Match } from "../dev-triage/model/types"
import {
  prototypeEvaluation,
  prototypeBuckets,
  prototypeJobs,
  prototypeListOptions,
} from "./bucket-matches-prototype-data"
import type {
  PrototypeBucket,
  PrototypeListVariant,
  PrototypeResume,
} from "./bucket-matches-prototype-data"
import { PrototypeScopeNavigation } from "./prototype-scope-navigation"

type ComparisonProps = {
  job: Job
  bucket: PrototypeBucket
  selected: PrototypeResume
  onSelect: (resume: PrototypeResume) => void
}

// Three list ownership proposals; all keep the previously chosen resume comparison table.
/** Mock-only exploration of user-wide jobs, bucket workspaces, and shared bucket views. */
export function BucketMatchesPrototypePage({
  variant,
  onVariantChange,
}: {
  variant: PrototypeListVariant
  onVariantChange: (variant: PrototypeListVariant) => void
}) {
  const [bucket, setBucket] = useState<PrototypeBucket>(prototypeBuckets[0])
  const [viewBucket, setViewBucket] = useState<PrototypeBucket | null>(null)
  const [jobId, setJobId] = useState(prototypeJobs[0].id)
  const [resumeId, setResumeId] = useState(bucket.resumes[0].id)
  const [query, setQuery] = useState("")
  const [applied, setApplied] = useState<ReadonlySet<string>>(() => new Set())
  const scopeBucket = variant === "bucket" ? bucket : viewBucket
  const visibleJobs = prototypeJobs.filter(
    (item) =>
      (!scopeBucket || item.bucketIds.includes(scopeBucket.id)) &&
      `${item.company} ${item.title}`
        .toLowerCase()
        .includes(query.toLowerCase())
  )
  const job = visibleJobs.find((item) => item.id === jobId) ?? visibleJobs.at(0)
  const resume =
    bucket.resumes.find((item) => item.id === resumeId) ?? bucket.resumes[0]
  const option = prototypeListOptions.find((item) => item.key === variant)
  const listTitle = scopeBucket?.title ?? "All your jobs"
  const stageKey = (id: string) =>
    variant === "bucket" ? `${bucket.id}:${id}` : id

  function changeBucket(next: PrototypeBucket) {
    setBucket(next)
    setResumeId(next.resumes[0].id)
  }
  function changeView(next: PrototypeBucket | null) {
    setViewBucket(next)
    if (next) changeBucket(next)
  }
  function toggleApplied(id: string) {
    const key = stageKey(id)
    setApplied((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <div className="min-h-dvh bg-sidebar text-foreground [--muted-foreground:var(--color-zinc-600)] dark:[--muted-foreground:var(--color-zinc-400)]">
      <header className="flex flex-wrap items-center gap-4 border-b px-5 py-4">
        <h1 className="flex items-center gap-2 text-sm font-semibold">
          <BriefcaseBusiness aria-hidden="true" className="size-5" />
          Job triage
        </h1>
        <div className="relative w-full max-w-sm sm:ml-12">
          <Search
            aria-hidden="true"
            className="absolute top-3 left-3 size-4 text-muted-foreground"
          />
          <Input
            aria-label="Search sample jobs"
            placeholder="Search company or title"
            className="bg-background pl-9"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <p className="text-xs text-muted-foreground sm:ml-auto">
          UI prototype · fictional data · nothing is saved
        </p>
      </header>

      <section
        aria-label="Current proposal"
        className="border-b bg-background px-5 py-3 text-xs"
      >
        <h2 className="font-semibold">{option?.label}</h2>
        <p className="mt-1 leading-5 text-muted-foreground">
          {option?.description}
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Mock interactions only · switching options resets the demo · list
          ownership is not decided
        </p>
      </section>

      <div className="flex flex-col lg:flex-row">
        <PrototypeScopeNavigation
          variant={variant}
          bucket={bucket}
          viewBucket={viewBucket}
          onBucketChange={changeBucket}
          onViewChange={changeView}
        />

        <main className="flex min-w-0 flex-1 flex-col border-x bg-background md:flex-row lg:mt-4 lg:mr-4">
          <section
            aria-label="Job list"
            className="shrink-0 border-b md:w-64 md:border-r md:border-b-0 xl:w-72"
          >
            <div className="flex items-center justify-between border-b px-4 py-3 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">{listTitle}</span>
              {visibleJobs.length} jobs
            </div>
            <div className="flex overflow-x-auto md:block">
              {visibleJobs.map((item) => (
                <Button
                  key={item.id}
                  variant="ghost"
                  aria-pressed={job?.id === item.id}
                  onClick={() => setJobId(item.id)}
                  className={cn(
                    "h-auto w-64 shrink-0 flex-col items-start gap-1 border-b px-4 py-4 text-left tracking-normal whitespace-normal normal-case md:w-full",
                    job?.id === item.id &&
                      "bg-sky-50 ring-sky-200 ring-inset dark:bg-sky-950"
                  )}
                >
                  <span className="text-xs text-muted-foreground">
                    {item.company}
                  </span>
                  <span className="text-sm leading-5 font-medium">
                    {item.title}
                  </span>
                  <span className="mt-2 text-[11px] font-normal text-muted-foreground">
                    {applied.has(stageKey(item.id)) ? "Applied" : "Inbox"} ·
                    Remote
                  </span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    {variant === "bucket"
                      ? `${bucket.resumes.length} resumes in this bucket`
                      : prototypeBuckets
                          .filter((group) => item.bucketIds.includes(group.id))
                          .map((group) => group.title)
                          .join(" · ")}
                  </span>
                </Button>
              ))}
            </div>
            {visibleJobs.length === 0 && (
              <p role="status" className="p-4 text-sm text-muted-foreground">
                No sample jobs match your search.
              </p>
            )}
          </section>

          <article
            aria-label="Job and bucket matches"
            className="min-w-0 flex-1 px-5 pt-6 pb-28 xl:px-8"
          >
            {job ? (
              <>
                <JobHeader
                  job={job}
                  labels={[]}
                  titleId="prototype-job-title"
                />
                <p className="mt-3 text-xs text-muted-foreground">
                  Posting quality {job.professionalism}% · job-level score,
                  shared by all resumes
                </p>
                <section
                  aria-label="Application status"
                  className="mt-4 flex flex-wrap items-center justify-between gap-3 border-y py-3"
                >
                  <div aria-live="polite">
                    <p className="text-sm font-medium">
                      {applied.has(stageKey(job.id)) ? "Applied" : "Inbox"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {variant === "bucket"
                        ? `Only in ${bucket.title}`
                        : "Shared across all buckets"}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => toggleApplied(job.id)}
                  >
                    {applied.has(stageKey(job.id))
                      ? "Move to inbox"
                      : "Mark applied"}
                  </Button>
                </section>
                <div className="mt-8 mb-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-sm font-semibold">
                      Match · {bucket.title}
                    </h2>
                    <span className="text-xs text-muted-foreground">
                      All {bucket.resumes.length} resumes · October 2026
                    </span>
                  </div>
                  {variant !== "bucket" && (
                    <div
                      role="group"
                      aria-label="Compare resume bucket"
                      className="mt-3 mb-2 flex flex-wrap gap-2"
                    >
                      {prototypeBuckets.map((item) => (
                        <Button
                          key={item.id}
                          size="sm"
                          variant={
                            bucket.id === item.id ? "secondary" : "outline"
                          }
                          aria-pressed={bucket.id === item.id}
                          aria-label={`Compare ${item.title}`}
                          onClick={() => changeBucket(item)}
                        >
                          {item.title}
                        </Button>
                      ))}
                    </div>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    Select a resume’s scores to inspect that match.
                  </p>
                </div>

                {!job.bucketIds.includes(bucket.id) && (
                  <p className="mb-4 border border-dashed p-3 text-xs text-muted-foreground">
                    No matches for this bucket yet. The job stays in your shared
                    library; try comparing the other bucket.
                  </p>
                )}
                <ResumeComparisonTable
                  job={job}
                  bucket={bucket}
                  selected={resume}
                  onSelect={(next) => setResumeId(next.id)}
                />
                <div className="mt-7">
                  <ResumeMatchDetails
                    job={job}
                    resume={resume}
                    bucketId={bucket.id}
                  />
                </div>
              </>
            ) : (
              <p className="py-12 text-sm text-muted-foreground">
                No jobs in this view. Clear the search or choose another scope.
              </p>
            )}
          </article>
        </main>
      </div>
      <output className="block border-t px-5 pt-3 pb-24 font-mono text-[10px] text-muted-foreground">
        Mock state · option: {variant} · list: {scopeBucket?.id ?? "user"} ·
        comparison bucket: {bucket.id} · job: {job?.id ?? "none"} · resume:{" "}
        {resume.id} · applied keys: {[...applied].join(", ") || "none"} ·
        persistence: none
      </output>
      <PrototypeSwitcher
        variants={prototypeListOptions}
        current={variant}
        onChange={onVariantChange}
      />
    </div>
  )
}

function ResumeComparisonTable({
  job,
  bucket,
  selected,
  onSelect,
}: ComparisonProps) {
  return (
    <div className="border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Resume</TableHead>
            <TableHead>Criteria met</TableHead>
            <TableHead>CV relevance</TableHead>
            <TableHead>Seniority fit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {bucket.resumes.map((resume) => {
            const evaluation = prototypeEvaluation(job.id, resume.id)
            const selectedRow = selected.id === resume.id
            const selectButton =
              "h-auto px-0 py-1 text-xs font-normal tracking-normal normal-case"
            return (
              <TableRow
                key={resume.id}
                className={
                  selectedRow ? "bg-sky-50 dark:bg-sky-950" : undefined
                }
              >
                <TableCell>
                  <Button
                    variant="ghost"
                    aria-pressed={selectedRow}
                    aria-label={`View ${resume.title} match`}
                    className={cn(selectButton, "items-start gap-1 text-left")}
                    onClick={() => onSelect(resume)}
                  >
                    <FileText aria-hidden="true" />
                    <span>{resume.title}</span>
                    {selectedRow && (
                      <Check aria-hidden="true" className="text-sky-700" />
                    )}
                  </Button>
                </TableCell>
                {evaluation.status === "ready" ? (
                  <>
                    <TableCell>
                      <Button
                        variant="ghost"
                        className={selectButton}
                        aria-label={`View ${resume.title} criteria`}
                        onClick={() => onSelect(resume)}
                      >
                        <MatchMeter
                          summary={summarizeMatch(
                            prototypeMatchEntry(job, resume, evaluation.match)
                          )}
                        />
                      </Button>
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        className={selectButton}
                        aria-label={`View ${resume.title} CV score`}
                        onClick={() => onSelect(resume)}
                      >
                        {evaluation.cv}%
                      </Button>
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        className={selectButton}
                        aria-label={`View ${resume.title} seniority score`}
                        onClick={() => onSelect(resume)}
                      >
                        {evaluation.seniority}%
                      </Button>
                    </TableCell>
                  </>
                ) : (
                  <TableCell
                    colSpan={3}
                    className="text-xs text-muted-foreground"
                  >
                    {evaluation.status === "processing"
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
  )
}

function ResumeMatchDetails({
  job,
  resume,
  bucketId,
}: {
  job: Job
  resume: PrototypeResume
  bucketId: string
}) {
  const evaluation = prototypeEvaluation(job.id, resume.id)
  return (
    <section
      aria-label={`Match details for ${resume.title}`}
      className="min-w-0 [&_.font-mono]:text-muted-foreground"
    >
      <div className="mb-4 flex flex-wrap items-center gap-2 border-b pb-3">
        <FileText aria-hidden="true" className="size-4 text-sky-700" />
        <h3 className="text-sm font-semibold">{resume.title}</h3>
        <span className="text-xs text-muted-foreground">
          Only this resume’s evidence is shown below
        </span>
      </div>
      {evaluation.status === "ready" ? (
        <CriteriaSection
          entry={prototypeMatchEntry(job, resume, evaluation.match)}
          bucket={{ id: bucketId, title: resume.title, original: resume }}
        />
      ) : (
        <div className="border border-dashed p-8 text-center">
          <h4 className="text-sm font-medium">
            {evaluation.status === "processing"
              ? "Matching in progress"
              : "No match yet"}
          </h4>
          <p className="mt-2 text-sm text-muted-foreground">
            {evaluation.status === "processing"
              ? `This job is being evaluated against ${resume.title}. Scores and evidence will appear here when ready.`
              : `This job hasn’t been evaluated against ${resume.title}. No scores or evidence to show.`}
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            Prototype only · no matching is started
          </p>
        </div>
      )}
    </section>
  )
}

// Existing criteria rendering expects triage, which this comparison deliberately does not model.
function prototypeMatchEntry(
  job: Job,
  resume: PrototypeResume,
  match: Match
): JobListEntry {
  return {
    resumeId: resume.id,
    job,
    match,
    triage: {
      seenAt: null,
      stage: null,
      stageChangedAt: null,
      hiddenAt: null,
      starredAt: null,
      appliedAt: null,
      note: null,
      labelIds: [],
    },
  }
}
