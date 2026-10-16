import { Link, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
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
import { type ClassifierId, type ClassifierResult, classifiers } from "#/lib/classifiers";
import {
  type Assessment,
  type FolderJob,
  type MatchResult,
  type Outcome,
  loadFolderJob,
  runClassifier,
  runMatch,
} from "#/lib/job-folder";
import { cn } from "#/lib/utils";

export const Route = createFileRoute("/")({
  validateSearch: z.object({ path: z.string().optional(), job: z.string().optional() }),
  loaderDeps: ({ search }) => ({ path: search.path, job: search.job }),
  loader: ({ deps: { path, job } }) => (path ? loadFolderJob({ data: { path, job } }) : null),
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
  const { path } = Route.useSearch();
  const result = Route.useLoaderData();

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">Match result</h1>
        <p className="text-muted-foreground">
          Each job criterion assessed against the candidate, with the job and resume text it relies
          on.
        </p>
      </header>

      <PathForm path={path} />

      {path && result?.ok && <FolderNav path={path} folder={result.data} />}

      {path && result?.ok && (
        <Classifiers
          key={result.data.job}
          path={path}
          job={result.data.job}
          results={result.data.classifiers}
        />
      )}

      {!result && (
        <Card>
          <CardHeader>
            <CardTitle>No folder selected</CardTitle>
            <CardDescription>
              Enter the path of a folder written by{" "}
              <code>bun src/cli match &lt;jobs-dir&gt; &lt;resume.md&gt; &lt;out-dir&gt;</code>.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {result && !result.ok && (
        <Alert variant="destructive">
          <AlertTitle>Cannot show this match</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap">{result.error}</AlertDescription>
        </Alert>
      )}

      {path &&
        result?.ok &&
        (result.data.match ? (
          <Matches data={result.data.match} />
        ) : (
          <NotMatched key={result.data.job} path={path} job={result.data.job} />
        ))}
    </main>
  );
}

function PathForm({ path }: { path?: string }) {
  const navigate = useNavigate({ from: Route.fullPath });

  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("path")?.toString().trim();
        navigate({ search: { path: value || undefined } });
      }}
    >
      <Input
        name="path"
        defaultValue={path}
        key={path}
        placeholder="/path/to/match-output-folder"
        aria-label="Match output folder path"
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
  path,
  job,
  results,
}: {
  path: string;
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
          <ClassifierRow key={id} path={path} job={job} id={id} result={results[id]} />
        ))}
      </CardContent>
    </Card>
  );
}

function ClassifierRow({
  path,
  job,
  id,
  result,
}: {
  path: string;
  job: string;
  id: ClassifierId;
  result?: ClassifierResult;
}) {
  const { running, error, run } = useJobAction(() =>
    runClassifier({ data: { path, job, classifier: id } }),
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
      {result?.aspects && (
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

function NotMatched({ path, job }: { path: string; job: string }) {
  const { running, error, run } = useJobAction(() => runMatch({ data: { path, job } }));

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

/** Previous/next job in a match output folder; ← and → keys navigate too. */
function FolderNav({ path, folder }: { path: string; folder: FolderJob }) {
  const navigate = useNavigate({ from: Route.fullPath });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable]")) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const job =
        event.key === "ArrowLeft"
          ? folder.previous
          : event.key === "ArrowRight"
            ? folder.next
            : undefined;
      if (job) navigate({ search: { path, job } });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [folder, navigate, path]);

  return (
    <nav aria-label="Jobs in folder" className="flex items-center gap-3">
      <NavButton path={path} job={folder.previous} label="Previous">
        <ChevronLeft aria-hidden="true" />
        Previous
      </NavButton>
      <span className="text-sm text-muted-foreground tabular-nums">
        {folder.index + 1} / {folder.total} ({folder.matched} matched)
      </span>
      <NavButton path={path} job={folder.next} label="Next">
        Next
        <ChevronRight aria-hidden="true" />
      </NavButton>
      <code className="min-w-0 truncate text-sm text-muted-foreground">{folder.job}</code>
    </nav>
  );
}

function NavButton({
  path,
  job,
  label,
  children,
}: {
  path: string;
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
      <Link from={Route.fullPath} search={{ path, job }}>
        {children}
      </Link>
    </Button>
  );
}

function Matches({ data }: { data: MatchResult }) {
  const { title, url } = data.jobMetadata;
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

function SummaryCard({ title, matches }: { title: string; matches: MatchResult["matches"] }) {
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
  matches: MatchResult["matches"];
  data: MatchResult;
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
  evidence: MatchResult["jobEvidence"];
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
