import { useState } from "react"
import { BriefcaseBusiness, Check, FileText, Inbox, Search } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { Input } from "#components/ui/input"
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
  prototypeJobs,
  prototypeResumes,
} from "./bucket-matches-prototype-data"

type PrototypeResume = (typeof prototypeResumes)[number]
type ComparisonProps = {
  job: Job
  selected: PrototypeResume
  onSelect: (resume: PrototypeResume) => void
}

/** In-memory bucket comparison; job-list and triage ownership remain intentionally undecided. */
export function BucketMatchesPrototypePage() {
  const [job, setJob] = useState(prototypeJobs[0])
  const [resume, setResume] = useState(prototypeResumes[0])
  const [query, setQuery] = useState("")
  const visibleJobs = prototypeJobs.filter((item) =>
    `${item.company} ${item.title}`.toLowerCase().includes(query.toLowerCase())
  )
  const comparison = { job, selected: resume, onSelect: setResume }

  return (
    <div className="min-h-dvh bg-sidebar text-foreground [--muted-foreground:var(--color-zinc-600)] dark:[--muted-foreground:var(--color-zinc-400)]">
      <header className="flex flex-wrap items-center gap-4 border-b px-5 py-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <BriefcaseBusiness aria-hidden="true" className="size-5" />
          Job triage
        </div>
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

      <div className="flex">
        <aside className="hidden w-52 shrink-0 space-y-6 p-5 lg:block">
          <div>
            <p className="text-[10px] font-semibold tracking-widest text-muted-foreground uppercase">
              Resume bucket
            </p>
            <p className="mt-2 text-sm font-semibold">Backend engineer</p>
            <p className="mt-1 text-xs text-muted-foreground">
              1 original · 3 derived resumes
            </p>
          </div>
          <div className="flex items-center gap-2 border-y py-3 text-sm">
            <Inbox aria-hidden="true" className="size-4" />
            Sample jobs
            <span className="ml-auto text-muted-foreground">
              {prototypeJobs.length}
            </span>
          </div>
          <div className="space-y-2 text-xs leading-5 text-muted-foreground">
            <p className="font-medium text-foreground">What we’re trying</p>
            <p>Compare every resume in this bucket against the same job.</p>
            <p>Select a resume to read its own evidence and questions.</p>
            <p className="border-t pt-3">
              User-wide vs bucket-owned job lists is still an open question.
            </p>
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col border-x bg-background md:flex-row lg:mt-4 lg:mr-4">
          <section
            aria-label="Sample jobs"
            className="shrink-0 border-b md:w-64 md:border-r md:border-b-0 xl:w-72"
          >
            <div className="flex items-center justify-between border-b px-4 py-3 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Sample jobs</span>
              {visibleJobs.length} jobs
            </div>
            <div className="flex overflow-x-auto md:block">
              {visibleJobs.map((item) => (
                <Button
                  key={item.id}
                  variant="ghost"
                  aria-pressed={job.id === item.id}
                  onClick={() => setJob(item)}
                  className={cn(
                    "h-auto w-64 shrink-0 flex-col items-start gap-1 border-b px-4 py-4 text-left tracking-normal whitespace-normal normal-case md:w-full",
                    job.id === item.id &&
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
                    3 evaluated · 1{" "}
                    {item.id === "northstar" ? "processing" : "not evaluated"}
                  </span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    Remote ·{" "}
                    {item.employmentType === "contractor"
                      ? "Contract"
                      : "Full-time"}
                  </span>
                </Button>
              ))}
            </div>
            {visibleJobs.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">
                No sample jobs match your search.
              </p>
            )}
          </section>

          <article
            aria-label="Job and bucket matches"
            className="min-w-0 flex-1 px-5 pt-6 pb-8 xl:px-8"
          >
            <JobHeader job={job} labels={[]} titleId="prototype-job-title" />
            <p className="mt-3 text-xs text-muted-foreground">
              Posting quality {job.professionalism}% · job-level score, shared
              by all resumes
            </p>
            <div className="mt-8 mb-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  Match · Backend engineer
                </h2>
                <span className="text-xs text-muted-foreground">
                  All 4 resumes · ready matches as of October 2026
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Select a resume’s scores to inspect that match.
              </p>
            </div>

            <ResumeComparisonTable {...comparison} />
            <div className="mt-7">
              <ResumeMatchDetails job={job} resume={resume} />
            </div>
          </article>
        </main>
      </div>
      <output className="block border-t px-5 py-3 font-mono text-[10px] text-muted-foreground">
        Mock state · bucket: backend · job: {job.id} · resume: {resume.id} ·
        persistence: none
      </output>
    </div>
  )
}

function ResumeComparisonTable({ job, selected, onSelect }: ComparisonProps) {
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
          {prototypeResumes.map((resume) => {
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
}: {
  job: Job
  resume: PrototypeResume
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
          bucket={{ id: "backend", title: resume.title, original: resume }}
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
