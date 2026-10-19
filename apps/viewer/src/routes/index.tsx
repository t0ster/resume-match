import { Link, createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, List } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { z } from "zod";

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
  type Outcome,
  loadCandidateJob,
  loadCandidateJobs,
  loadCandidates,
  runClassifier,
  runMatch,
  setMessageSent,
} from "#/lib/match-store";
import { cn } from "#/lib/utils";
import type { ClassifierId, ClassifierResult } from "@/packages/classify";
import type { Assessment, CriterionMatch, MatchResult } from "@/packages/matching";
import type { JobSalary, SalaryPeriod } from "@/packages/structured-job";
import type { CandidateJob, JobSummary, MetCount } from "@/packages/usecase-v0";

const sortColumns = [
  "job",
  "message_sent",
  "salary",
  "required",
  "preferred",
  ...Object.keys(classifiers),
] as ["job", "message_sent", "salary", "required", "preferred", ...ClassifierId[]];
type SortColumn = (typeof sortColumns)[number];

/** A store and one of its candidates; every job view and action is scoped to both. */
interface Scope {
  store: string;
  candidate: string;
}

export const Route = createFileRoute("/")({
  validateSearch: z.object({
    store: z.string().optional(),
    candidate: z.string().optional(),
    job: z.string().optional(),
    sort: z.enum(sortColumns).optional(),
    order: z.enum(["asc", "desc"]).optional(),
  }),
  loaderDeps: ({ search: { store, candidate, job } }) => ({ store, candidate, job }),
  loader: async ({ deps: { store, candidate, job } }) => {
    if (!store) return null;
    if (!candidate) {
      const result = await loadCandidates({ data: { store } });
      if (result.ok && result.data.length === 1) {
        throw redirect({ to: "/", search: { store, candidate: result.data[0] } });
      }
      return { view: "candidates" as const, result };
    }
    if (job) {
      return {
        view: "job" as const,
        result: await loadCandidateJob({ data: { store, candidate, job } }),
      };
    }
    return {
      view: "jobs" as const,
      result: await loadCandidateJobs({ data: { store, candidate } }),
    };
  },
  component: MatchResultPage,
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

function MatchResultPage() {
  const { store, candidate } = Route.useSearch();
  const loaded = Route.useLoaderData();
  const result = loaded?.result;
  const scope = store && candidate ? { store, candidate } : undefined;

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">
          {loaded?.view === "job"
            ? "Match result"
            : loaded?.view === "candidates"
              ? "Candidates"
              : "Jobs"}
        </h1>
        <p className="text-muted-foreground">
          {loaded?.view === "job"
            ? "Each job criterion assessed against the candidate, with the job and resume text it relies on."
            : loaded?.view === "candidates"
              ? "Every candidate in the store."
              : "Every job in the store with its met criterions and classifier scores."}
        </p>
      </header>

      <StoreForm store={store} />

      {!loaded && (
        <Card>
          <CardHeader>
            <CardTitle>No store selected</CardTitle>
            <CardDescription>
              Enter the path of a store written by{" "}
              <code>bun src/cli match &lt;jobs-dir&gt; &lt;resume.md&gt; &lt;store-dir&gt;</code>.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {result && !result.ok && (
        <Alert variant="destructive">
          <AlertTitle>Cannot show this {loaded?.view === "job" ? "match" : "store"}</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap">{result.error}</AlertDescription>
        </Alert>
      )}

      {store && loaded?.view === "candidates" && loaded.result.ok && (
        <CandidateList store={store} candidates={loaded.result.data} />
      )}

      {scope && loaded?.view === "jobs" && loaded.result.ok && (
        <JobsTable scope={scope} jobs={loaded.result.data} />
      )}

      {scope && loaded?.view === "job" && loaded.result.ok && (
        <JobView scope={scope} job={loaded.result.data} />
      )}
    </main>
  );
}

function CandidateList({ store, candidates }: { store: string; candidates: string[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{candidates.length} candidates</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {candidates.map((candidate) => (
          <Link
            key={candidate}
            from={Route.fullPath}
            search={{ store, candidate }}
            className="font-mono hover:underline"
          >
            {candidate}
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

function JobView({ scope, job }: { scope: Scope; job: CandidateJob }) {
  return (
    <>
      <JobNav scope={scope} job={job} />
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium">Message sent</span>
        <MessageSentControl
          key={job.job}
          store={scope.store}
          jobId={job.job}
          title={job.title}
          tags={job.tags}
        />
      </div>
      <Classifiers key={job.job} scope={scope} job={job.job} results={job.classifiers} />
      {job.match ? (
        <Matches data={job.match} title={job.title} url={job.url} />
      ) : (
        <NotMatched key={job.job} scope={scope} job={job.job} />
      )}
    </>
  );
}

/** Missing values sort last in either order. */
function sortValue(job: JobSummary, column: SortColumn): string | number | undefined {
  if (column === "job") return job.title ?? job.jobId;
  if (column === "message_sent") return Number(job.tags.includes("message_sent"));
  if (column === "salary") {
    const { salary } = job;
    // Published ranges (by max) rank above relative levels, which share no scale with them.
    return salary && ("level" in salary ? salary.level : 1e9 + salary.max);
  }
  if (column === "required" || column === "preferred") {
    const count = job[column];
    return count && (count.total ? count.met / count.total : 1);
  }
  return job.scores[column];
}

/** Jobs in store order (newest posting first) until a column header sets a sort. */
function JobsTable({ scope, jobs }: { scope: Scope; jobs: JobSummary[] }) {
  const { sort, order = "asc" } = Route.useSearch();
  const sorted = [...jobs].sort((a, b) => {
    if (!sort) return 0;
    const x = sortValue(a, sort);
    const y = sortValue(b, sort);
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
    const compared = x < y ? -1 : x > y ? 1 : 0;
    return order === "asc" ? compared : -compared;
  });
  const matched = jobs.filter((job) => job.required).length;

  const header = (column: SortColumn, label: string, className?: string) => {
    const active = sort === column;
    // Scores read best-first, so a fresh numeric sort starts descending.
    const next = active ? (order === "asc" ? "desc" : "asc") : column === "job" ? "asc" : "desc";
    return (
      <TableHead
        className={className}
        aria-sort={active ? (order === "asc" ? "ascending" : "descending") : undefined}
      >
        <Link
          from={Route.fullPath}
          search={{ ...scope, sort: column, order: next }}
          className={cn(
            "inline-flex items-center gap-1 hover:text-foreground",
            active && "text-foreground",
          )}
        >
          {label}
          {active &&
            (order === "asc" ? (
              <ArrowUp className="size-3" aria-hidden="true" />
            ) : (
              <ArrowDown className="size-3" aria-hidden="true" />
            ))}
        </Link>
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
            {sorted.map((job) => (
              <TableRow key={job.jobId}>
                <TableCell className="max-w-0 min-w-72 whitespace-normal">
                  <Link
                    from={Route.fullPath}
                    search={{ ...scope, job: job.jobId }}
                    className="flex flex-col hover:underline"
                  >
                    <span className="font-medium">{job.title ?? job.jobId}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {job.company ? `${job.company} · ` : ""}
                      {job.jobId}
                    </span>
                  </Link>
                </TableCell>
                <TableCell className="text-center whitespace-normal">
                  <MessageSentControl
                    store={scope.store}
                    jobId={job.jobId}
                    title={job.title}
                    tags={job.tags}
                  />
                </TableCell>
                <SalaryCell salary={job.salary} />
                <MetCell count={job.required} />
                <MetCell count={job.preferred} />
                {(Object.keys(classifiers) as ClassifierId[]).map((id) => (
                  <ScoreCell key={id} score={job.scores[id]} />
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
  store,
  jobId,
  title,
  tags,
}: {
  store: string;
  jobId: string;
  title?: string;
  tags: string[];
}) {
  const sent = tags.includes("message_sent");
  const { running, error, run } = useJobAction(() =>
    setMessageSent({ data: { store, job: jobId, sent: !sent } }),
  );

  return (
    <div className="flex flex-col items-center gap-2">
      <input
        type="checkbox"
        checked={sent}
        disabled={running}
        onChange={run}
        aria-label={`Message sent for ${title ?? jobId} (${jobId})`}
        aria-busy={running}
        className="size-4 cursor-pointer accent-primary disabled:cursor-wait"
      />
      <ActionError title="Could not update message status" error={error} />
    </div>
  );
}

const periodLabels: Record<SalaryPeriod, string> = {
  HOUR: "h",
  DAY: "day",
  WEEK: "wk",
  MONTH: "mo",
  YEAR: "yr",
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

function StoreForm({ store }: { store?: string }) {
  const navigate = useNavigate({ from: Route.fullPath });

  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("store")?.toString().trim();
        navigate({ search: { store: value || undefined } });
      }}
    >
      <Input
        name="store"
        defaultValue={store}
        key={store}
        placeholder="/path/to/match-store"
        aria-label="Match store path"
        className="font-mono"
      />
      <Button type="submit">Open</Button>
    </form>
  );
}

/** Runs a server action that writes job outputs, then reloads the route to show them. */
function useJobAction(action: () => Promise<Outcome<unknown>>) {
  const router = useRouter();
  const [state, setState] = useState<{ running: boolean; error?: string }>({ running: false });
  const run = async () => {
    setState({ running: true });
    const result = await action().catch((error: Error) => ({
      ok: false as const,
      error: error.message,
    }));
    if (result.ok) await router.invalidate();
    setState({ running: false, error: result.ok ? undefined : result.error });
  };
  return { ...state, run };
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
  scope,
  job,
  results,
}: {
  scope: Scope;
  job: string;
  results: Partial<Record<ClassifierId, ClassifierResult>>;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Classifiers</CardTitle>
        <CardDescription>Scores from 0 to 1.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col divide-y">
        {(Object.keys(classifiers) as ClassifierId[]).map((id) => (
          <ClassifierRow key={id} scope={scope} job={job} id={id} result={results[id]} />
        ))}
      </CardContent>
    </Card>
  );
}

function ClassifierRow({
  scope,
  job,
  id,
  result,
}: {
  scope: Scope;
  job: string;
  id: ClassifierId;
  result?: ClassifierResult;
}) {
  const { running, error, run } = useJobAction(() =>
    runClassifier({ data: { ...scope, job, classifier: id } }),
  );

  return (
    <div className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium">{classifiers[id].label}</span>
          <span className="text-sm text-muted-foreground">{classifiers[id].description}</span>
        </div>
        {result && (
          <span className="text-lg font-semibold tabular-nums">{result.score.toFixed(2)}</span>
        )}
        <Button variant="outline" size="sm" disabled={running} onClick={run}>
          {running ? "Running…" : result ? "Rerun" : "Run"}
        </Button>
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
      <ActionError title="Classifier failed" error={error} />
    </div>
  );
}

function NotMatched({ scope, job }: { scope: Scope; job: string }) {
  const { running, error, run } = useJobAction(() => runMatch({ data: { ...scope, job } }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Not matched yet</CardTitle>
        <CardDescription>
          This job has no <code>match.json</code>. Matching takes about a minute.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Button className="w-fit" disabled={running} onClick={run}>
          {running ? "Matching…" : "Run match"}
        </Button>
        <ActionError title="Matching failed" error={error} />
      </CardContent>
    </Card>
  );
}

/** Previous/next job in the candidate's job list; ← and → keys navigate too. */
function JobNav({ scope, job: current }: { scope: Scope; job: CandidateJob }) {
  const navigate = useNavigate({ from: Route.fullPath });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable]")) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const job =
        event.key === "ArrowLeft"
          ? current.previous
          : event.key === "ArrowRight"
            ? current.next
            : undefined;
      if (job) navigate({ search: { ...scope, job } });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [current, navigate, scope]);

  return (
    <nav aria-label="Jobs of the candidate" className="flex items-center gap-3">
      <Button variant="outline" size="sm" asChild>
        <Link from={Route.fullPath} search={{ ...scope }}>
          <List aria-hidden="true" />
          All jobs
        </Link>
      </Button>
      <NavButton scope={scope} job={current.previous} label="Previous">
        <ChevronLeft aria-hidden="true" />
        Previous
      </NavButton>
      <span className="text-sm text-muted-foreground tabular-nums">
        {current.index + 1} / {current.total} ({current.matched} matched)
      </span>
      <NavButton scope={scope} job={current.next} label="Next">
        Next
        <ChevronRight aria-hidden="true" />
      </NavButton>
      <code className="min-w-0 truncate text-sm text-muted-foreground">{current.job}</code>
    </nav>
  );
}

function NavButton({
  scope,
  job,
  label,
  children,
}: {
  scope: Scope;
  job?: string;
  label: string;
  children: React.ReactNode;
}) {
  if (!job) {
    return (
      <Button variant="outline" size="sm" disabled aria-label={`${label} (none)`}>
        {children}
      </Button>
    );
  }
  return (
    <Button variant="outline" size="sm" asChild>
      <Link from={Route.fullPath} search={{ ...scope, job }}>
        {children}
      </Link>
    </Button>
  );
}

/** Display indexes resolved from stored inputs, not persisted in the match. */
type MatchDisplayData = MatchResult & {
  criterions: Record<string, NonNullable<CandidateJob["match"]>["job"]["criterions"][number]>;
  jobEvidence: Record<string, { quote: string }>;
  candidateEvidence: Record<string, { quote: string }>;
};

function Matches({
  data: sources,
  title,
  url,
}: {
  data: NonNullable<CandidateJob["match"]>;
  title?: string;
  url?: string;
}) {
  const data: MatchDisplayData = {
    ...sources.result,
    criterions: Object.fromEntries(
      sources.job.criterions.map((criterion) => [criterion.id, criterion]),
    ),
    jobEvidence: sources.job.evidence,
    candidateEvidence: Object.fromEntries(
      sources.candidate.lines.map(({ id, text }) => [id, { quote: text }]),
    ),
  };
  const byImportance = (importance: "required" | "preferred") =>
    data.matches.filter(
      ({ criterionId }) => data.criterions[criterionId]?.importance === importance,
    );
  const required = byImportance("required");
  const preferred = byImportance("preferred");

  return (
    <>
      {typeof title === "string" && (
        <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      )}
      {typeof url === "string" && /^https?:\/\//.test(url) && (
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
        <SummaryCard title="Required" matches={required} />
        <SummaryCard title="Preferred" matches={preferred} />
      </div>
      <MatchesCard title="Required" matches={required} data={data} />
      <MatchesCard title="Preferred" matches={preferred} data={data} />
    </>
  );
}

function SummaryCard({ title, matches }: { title: string; matches: CriterionMatch[] }) {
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

function MatchesCard({
  title,
  matches,
  data,
}: {
  title: string;
  matches: CriterionMatch[];
  data: MatchDisplayData;
}) {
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
              const criterion = data.criterions[match.criterionId];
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
                      <span className="font-medium">{criterion?.description}</span>
                      <Quotes
                        ids={criterion?.evidenceIds ?? []}
                        evidence={data.jobEvidence}
                        label="Job"
                      />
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
                      <Quotes
                        ids={match.candidateEvidenceIds}
                        evidence={data.candidateEvidence}
                        label="Resume"
                      />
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

function Quotes({
  ids,
  evidence,
  label,
}: {
  ids: string[];
  evidence: Record<string, { quote: string }>;
  label: string;
}) {
  if (!ids.length) return null;

  return (
    <div className="flex flex-col gap-1">
      {ids.map((id) => (
        <blockquote key={id} className="border-l-2 pl-3 text-sm text-muted-foreground">
          <span className="mr-1 text-xs font-medium uppercase">{label}</span>
          {evidence[id]?.quote ?? "Missing quote"}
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
