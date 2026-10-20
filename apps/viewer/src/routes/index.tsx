import { createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, List } from "lucide-react";
import { Fragment, useCallback, useEffect } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { classifiers } from "#/lib/classifiers";
import {
  type SortColumn,
  nextSort,
  queries,
  useAppContext,
  useCandidates,
  useJobNav,
  useJobs,
  useMatch,
  useNavigateApp,
  useRunClassifiers,
  useRunMatch,
  useSetMessageSent,
  useSortedJobs,
  viewerSearchSchema,
} from "#/lib/state";
import { cn } from "#/lib/utils";
import type { ClassifierId, ClassifierResult } from "@/packages/classify";
import type { Assessment } from "@/packages/matching-core";
import type { JobSalary, SalaryPeriod } from "@/packages/structured-job";
import type {
  CandidateJobMatch,
  CriterionAssessment,
  EvidenceQuote,
  MetCount,
} from "@/packages/usecase-v0";

export const Route = createFileRoute("/")({
  validateSearch: viewerSearchSchema,
  loaderDeps: ({ search: { store, candidate, job } }) => ({ store, candidate, job }),
  // Loaders fill the query cache and check the URL; components read through query hooks.
  loader: async ({ context: { queryClient }, deps: { store, candidate, job } }) => {
    if (!store) return;
    const [candidates, jobs] = await Promise.all([
      queryClient.ensureQueryData(queries.candidates(store)),
      candidate ? queryClient.ensureQueryData(queries.jobs(store, candidate)) : undefined,
      candidate && job
        ? queryClient.ensureQueryData(queries.match(store, candidate, job))
        : undefined,
    ]);
    if (!candidate) {
      if (candidates[0]) throw redirect({ to: "/", search: { store, candidate: candidates[0] } });
      return;
    }
    if (!candidates.includes(candidate)) throw new Error(`Store has no candidate ${candidate}`);
    if (job && !jobs?.some(({ jobId }) => jobId === job)) {
      throw new Error(`Store has no job ${job}`);
    }
  },
  errorComponent: ({ error }) => (
    <Page>
      <Alert variant="destructive">
        <AlertTitle>Cannot show this store</AlertTitle>
        <AlertDescription className="whitespace-pre-wrap">
          {error instanceof Error ? error.message : String(error)}
        </AlertDescription>
      </Alert>
    </Page>
  ),
  component: () => (
    <Page>
      <ViewerContent />
    </Page>
  ),
});

const assessmentLabels: Record<Assessment, string> = {
  met: "Met",
  not_met: "Not met",
  unknown: "Unknown",
};

const assessmentClasses: Record<Assessment, string> = {
  met: "border-transparent bg-emerald-600 text-white",
  not_met: "border-transparent bg-red-600 text-white",
  unknown: "border-transparent bg-amber-500 text-white",
};

function Page({ children }: { children: React.ReactNode }) {
  const jobId = useAppContext((c) => c.jobId);

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">{jobId ? "Match result" : "Jobs"}</h1>
        <p className="text-muted-foreground">
          {jobId
            ? "Each job criterion assessed against the candidate, with the job and resume text it relies on."
            : "Every job in the store with its met criterions and classifier scores."}
        </p>
      </header>
      <StoreForm />
      {children}
    </main>
  );
}

function ViewerContent() {
  const { storePath, candidateId, jobId } = useAppContext();
  const { data: candidates } = useCandidates();

  if (!storePath) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No store selected</CardTitle>
          <CardDescription>
            Enter the path of a store written by <code>usecase-v0</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }
  if (candidates?.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No candidates</CardTitle>
          <CardDescription>This store has no candidates yet.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  if (!candidateId) return null;
  return (
    <>
      <CandidateSwitcher />
      {/* Keyed so action state never carries over to another store, candidate or job. */}
      <Fragment key={`${storePath}\n${candidateId}`}>
        <JobsReloadError />
        {jobId ? <JobView key={jobId} jobId={jobId} /> : <JobsTable />}
      </Fragment>
    </>
  );
}

function CandidateSwitcher() {
  const candidateId = useAppContext((c) => c.candidateId);
  const { data: candidates = [] } = useCandidates();
  const navigateApp = useNavigateApp();

  return (
    <label className="flex items-center gap-3 text-sm font-medium">
      Candidate
      <select
        value={candidateId}
        onChange={(event) => {
          const candidateId = event.target.value;
          navigateApp((c) => ({ ...c, candidateId }));
        }}
        className="h-9 rounded-md border bg-transparent px-3 font-mono"
      >
        {candidates.map((id) => (
          <option key={id} value={id}>
            {id}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A failed refetch keeps the earlier rows. */
function JobsReloadError() {
  const { error } = useJobs();
  return <ActionError title="Could not reload jobs; showing earlier data" error={error?.message} />;
}

function StoreForm() {
  const storePath = useAppContext((c) => c.storePath);
  const navigateApp = useNavigateApp();

  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("store")?.toString().trim();
        if (value) navigateApp(() => ({ storePath: value }));
      }}
    >
      <Input
        name="store"
        defaultValue={storePath}
        key={storePath}
        placeholder="/path/to/match-store"
        aria-label="Match store path"
        className="font-mono"
      />
      <Button type="submit">Open</Button>
    </form>
  );
}

/** Jobs in store order (newest posting first) until a column header sets a sort. */
function JobsTable() {
  const { data: jobs } = useSortedJobs();
  const sort = useAppContext((c) => c.sort);
  const navigateApp = useNavigateApp();
  if (!jobs) return null;
  const matched = jobs.filter((job) => job.matched).length;

  const header = (column: SortColumn, label: string, className?: string) => {
    const active = sort?.column === column;
    return (
      <TableHead
        key={column}
        className={className}
        aria-sort={active ? (sort.order === "asc" ? "ascending" : "descending") : undefined}
      >
        <button
          type="button"
          onClick={() => navigateApp((c) => ({ ...c, sort: nextSort(c.sort, column) }))}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1 hover:text-foreground",
            active && "text-foreground",
          )}
        >
          {label}
          {active &&
            (sort.order === "asc" ? (
              <ArrowUp className="size-3" aria-hidden="true" />
            ) : (
              <ArrowDown className="size-3" aria-hidden="true" />
            ))}
        </button>
      </TableHead>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{jobs.length} jobs</CardTitle>
        <CardDescription>
          {matched} matched. Scores from 0 to 1; met columns count met criterions.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              {header("job", "Job")}
              {header("message_sent", "Message sent", "w-28 text-center whitespace-normal")}
              {header("salary", "Salary", "w-32 text-right")}
              {header("required", "Required met", "w-28 text-right")}
              {header("preferred", "Preferred met", "w-28 text-right")}
              {(Object.keys(classifiers) as ClassifierId[]).map((id) =>
                header(id, classifiers[id].label, "w-28 whitespace-normal text-right"),
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {jobs.map((job) => (
              <TableRow key={job.jobId}>
                <TableCell className="max-w-0 min-w-72 whitespace-normal">
                  <button
                    type="button"
                    onClick={() => navigateApp((c) => ({ ...c, jobId: job.jobId }))}
                    className="flex cursor-pointer flex-col text-left hover:underline"
                  >
                    <span className="font-medium">{job.title}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {job.company} · {job.jobId}
                    </span>
                  </button>
                </TableCell>
                <TableCell className="text-center whitespace-normal">
                  <MessageSentControl jobId={job.jobId} title={job.title} sent={job.messageSent} />
                </TableCell>
                <SalaryCell salary={job.salary} />
                <MetCell count={job.required} />
                <MetCell count={job.preferred} />
                {(Object.keys(classifiers) as ClassifierId[]).map((id) => (
                  <ScoreCell key={id} score={job.classifiers[id]?.score} />
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** Persists the shared message_sent tag; this records status and sends no message. */
function MessageSentControl({
  jobId,
  title,
  sent,
}: {
  jobId: string;
  title: string;
  sent: boolean;
}) {
  const update = useSetMessageSent(jobId);

  return (
    <div className="flex flex-col items-center gap-2">
      <input
        type="checkbox"
        checked={sent}
        disabled={update.isPending}
        onChange={() => update.mutate(!sent)}
        aria-label={`Message sent for ${title} (${jobId})`}
        aria-busy={update.isPending}
        className="size-4 cursor-pointer accent-primary disabled:cursor-wait"
      />
      <ActionError title="Could not update message status" error={update.error?.message} />
    </div>
  );
}

const periodLabels: Record<SalaryPeriod, string> = {
  hour: "h",
  day: "day",
  week: "wk",
  month: "mo",
  year: "yr",
};

/** A published range as numbers, else Djinni's relative level as filled $ points. */
function SalaryCell({ salary }: { salary?: JobSalary }) {
  if (!salary) return <TableCell className="text-right text-muted-foreground">—</TableCell>;
  if ("level" in salary) {
    return (
      <TableCell
        className="text-right font-medium tabular-nums"
        title={`Salary level ${salary.level} of ${salary.maxLevel} relative to other Djinni jobs`}
      >
        <span className="text-emerald-700">{"$".repeat(salary.level)}</span>
        <span className="text-muted-foreground/40">
          {"$".repeat(Math.max(0, salary.maxLevel - salary.level))}
        </span>
      </TableCell>
    );
  }
  const { min, max, consideredMax, currency, period } = salary;
  const prefix = currency === "USD" ? "$" : `${currency} `;
  return (
    <TableCell className="text-right tabular-nums">
      <div>
        {prefix}
        {min === max ? min : `${min}–${max}`}
        <span className="text-muted-foreground">/{periodLabels[period]}</span>
      </div>
      {consideredMax !== undefined && (
        <div className="text-xs text-muted-foreground">
          up to {prefix}
          {consideredMax}
        </div>
      )}
    </TableCell>
  );
}

function MetCell({ count }: { count?: MetCount }) {
  return (
    <TableCell className="text-right tabular-nums">
      {count ? `${count.met}/${count.total}` : <span className="text-muted-foreground">—</span>}
    </TableCell>
  );
}

/** Tinted by score so high and low scores stand out while scanning. */
function ScoreCell({ score }: { score?: number }) {
  if (score === undefined) {
    return <TableCell className="text-right text-muted-foreground">—</TableCell>;
  }
  return (
    <TableCell className="text-right tabular-nums">
      <span
        className="rounded px-1.5 py-0.5"
        style={{
          backgroundColor: `color-mix(in oklch, var(--color-emerald-500) ${Math.round(score * 45)}%, transparent)`,
        }}
      >
        {score.toFixed(2)}
      </span>
    </TableCell>
  );
}

function JobView({ jobId }: { jobId: string }) {
  const { data: nav } = useJobNav(jobId);
  // undefined until loaded; null when the job is not matched.
  const { data: match, error: matchError } = useMatch(jobId);
  const job = nav?.job;
  if (!nav || !job) return null;

  return (
    <>
      <JobNav {...nav} jobId={jobId} />
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium">Message sent</span>
        <MessageSentControl jobId={jobId} title={job.title} sent={job.messageSent} />
      </div>
      <Classifiers jobId={jobId} results={job.classifiers} />
      {match === undefined ? (
        <ActionError title="Loading the match failed" error={matchError?.message} />
      ) : (
        <MatchRun jobId={jobId} matched={match !== null} />
      )}
      {match && <Matches match={match} title={job.title} url={job.url} />}
    </>
  );
}

function ActionError({ title, error }: { title: string; error?: string }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
    </Alert>
  );
}

function Classifiers({
  jobId,
  results,
}: {
  jobId: string;
  results: Partial<Record<ClassifierId, ClassifierResult>>;
}) {
  const run = useRunClassifiers(jobId);
  const ran = Object.keys(results).length > 0;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Classifiers</CardTitle>
          <CardDescription>Scores from 0 to 1.</CardDescription>
        </div>
        <Button variant="outline" size="sm" disabled={run.isPending} onClick={() => run.mutate()}>
          {run.isPending ? "Running…" : ran ? "Rerun all" : "Run all"}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ActionError title="Classifiers failed" error={run.error?.message} />
        <div className="flex flex-col divide-y">
          {(Object.keys(classifiers) as ClassifierId[]).map((id) => (
            <ClassifierRow key={id} id={id} result={results[id]} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function ClassifierRow({ id, result }: { id: ClassifierId; result?: ClassifierResult }) {
  return (
    <div className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium">{classifiers[id].label}</span>
          <span className="text-sm text-muted-foreground">{classifiers[id].description}</span>
        </div>
        <span className="text-lg font-semibold tabular-nums">
          {result ? result.score.toFixed(2) : "—"}
        </span>
      </div>
      {result?.classifier === "professionalism-aspects" && (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 text-sm text-muted-foreground sm:w-1/2">
          {Object.entries(result.aspects).map(([aspect, { score }]) => (
            <Fragment key={aspect}>
              <dt>{aspect}</dt>
              <dd className="tabular-nums">{score.toFixed(2)}</dd>
            </Fragment>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Runs the match, or reruns it once matched, overwriting match.json. */
function MatchRun({ jobId, matched }: { jobId: string; matched: boolean }) {
  const run = useRunMatch(jobId);
  const start = () => run.mutate();

  if (matched) {
    return (
      <div className="flex flex-col gap-4">
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={run.isPending}
          onClick={start}
        >
          {run.isPending ? "Matching…" : "Rerun match"}
        </Button>
        <ActionError title="Matching failed" error={run.error?.message} />
      </div>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Not matched yet</CardTitle>
        <CardDescription>
          This job has no <code>match.json</code>. Matching takes about a minute.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Button className="w-fit" disabled={run.isPending} onClick={start}>
          {run.isPending ? "Matching…" : "Run match"}
        </Button>
        <ActionError title="Matching failed" error={run.error?.message} />
      </CardContent>
    </Card>
  );
}

/** Previous/next job in the candidate's job list; ← and → keys navigate too. */
function JobNav({
  jobId,
  index,
  total,
  matchedJobs,
  previousJobId,
  nextJobId,
}: {
  jobId: string;
  index: number;
  total: number;
  matchedJobs: number;
  previousJobId?: string;
  nextJobId?: string;
}) {
  const navigateApp = useNavigateApp();
  const openJob = useCallback(
    (jobId: string) => navigateApp((c) => ({ ...c, jobId })),
    [navigateApp],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const job =
        event.key === "ArrowLeft"
          ? previousJobId
          : event.key === "ArrowRight"
            ? nextJobId
            : undefined;
      if (job) openJob(job);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openJob, previousJobId, nextJobId]);

  return (
    <nav aria-label="Jobs of the candidate" className="flex items-center gap-3">
      <Button
        variant="outline"
        size="sm"
        onClick={() => navigateApp((c) => ({ ...c, jobId: undefined }))}
      >
        <List aria-hidden="true" />
        All jobs
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={!previousJobId}
        onClick={() => previousJobId && openJob(previousJobId)}
      >
        <ChevronLeft aria-hidden="true" />
        Previous
      </Button>
      <span className="text-sm text-muted-foreground tabular-nums">
        {index + 1} / {total} ({matchedJobs} matched)
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={!nextJobId}
        onClick={() => nextJobId && openJob(nextJobId)}
      >
        Next
        <ChevronRight aria-hidden="true" />
      </Button>
      <code className="min-w-0 truncate text-sm text-muted-foreground">{jobId}</code>
    </nav>
  );
}

function Matches({ match, title, url }: { match: CandidateJobMatch; title: string; url: string }) {
  return (
    <>
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      {/^https?:\/\//.test(url) && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="w-fit break-all text-primary underline underline-offset-4 hover:no-underline"
        >
          View job posting (opens in new tab)
        </a>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SummaryCard title="Required" matches={match.required} />
        <SummaryCard title="Preferred" matches={match.preferred} />
      </div>
      <MatchesCard title="Required" matches={match.required} />
      <MatchesCard title="Preferred" matches={match.preferred} />
    </>
  );
}

function SummaryCard({ title, matches }: { title: string; matches: CriterionAssessment[] }) {
  const count = (assessment: Assessment) =>
    matches.filter((match) => match.assessment === assessment).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{matches.length} criterions</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {(["met", "not_met", "unknown"] as const).map((assessment) => (
          <AssessmentBadge key={assessment} assessment={assessment}>
            {count(assessment)} {assessmentLabels[assessment].toLowerCase()}
          </AssessmentBadge>
        ))}
      </CardContent>
    </Card>
  );
}

function MatchesCard({ title, matches }: { title: string; matches: CriterionAssessment[] }) {
  if (!matches.length) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title} criterions</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">#</TableHead>
              <TableHead className="w-2/5">Criterion</TableHead>
              <TableHead className="w-28">Assessment</TableHead>
              <TableHead>Reason</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {matches.map((match, index) => {
              // Numbers restart per table, so anchors carry the table, e.g. #required-3.
              const anchor = `${title.toLowerCase()}-${index + 1}`;
              return (
                <TableRow
                  key={match.criterionId}
                  id={anchor}
                  className="scroll-mt-4 align-top target:bg-amber-100/60"
                >
                  <TableCell>
                    <a
                      href={`#${anchor}`}
                      aria-label={`Link to ${title.toLowerCase()} criterion ${index + 1}`}
                      className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {index + 1}
                    </a>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex flex-col gap-2">
                      <span className="font-medium">{match.criterion}</span>
                      <Quotes evidence={match.jobEvidence} label="Job" />
                    </div>
                  </TableCell>
                  <TableCell>
                    <AssessmentBadge assessment={match.assessment}>
                      {assessmentLabels[match.assessment]}
                    </AssessmentBadge>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex flex-col gap-2">
                      <span>{match.reason}</span>
                      <Quotes evidence={match.candidateEvidence} label="Resume" />
                      {match.followUpQuestion && (
                        <p className="rounded-md bg-muted px-3 py-2 text-sm">
                          <span className="font-medium">Ask: </span>
                          {match.followUpQuestion}
                        </p>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Quotes({ evidence, label }: { evidence: EvidenceQuote[]; label: string }) {
  if (!evidence.length) return null;

  return (
    <div className="flex flex-col gap-1">
      {evidence.map(({ id, quote }) => (
        <blockquote key={id} className="border-l-2 pl-3 text-sm text-muted-foreground">
          <span className="mr-1 text-xs font-medium uppercase">{label}</span>
          {quote ?? "Missing quote"}
        </blockquote>
      ))}
    </div>
  );
}

function AssessmentBadge({
  assessment,
  children,
}: {
  assessment: Assessment;
  children: React.ReactNode;
}) {
  return <Badge className={cn(assessmentClasses[assessment])}>{children}</Badge>;
}
