import { useQuery } from "@tanstack/react-query"
import type { JobSummary } from "@repo/backend/api/client"
import { Button } from "#components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import { jobEntriesQueryOptions } from "#pages/dev-handjob/api/handjob.queries.ts"

/** Debug view of the complete job-list response, including hidden and offline jobs. */
export function JobEntriesPanel({
  resumeId,
  onSelectJob,
}: {
  resumeId: string
  onSelectJob: (job: JobSummary) => void
}) {
  const entries = useQuery(jobEntriesQueryOptions(resumeId))

  return (
    <Card className="mb-8">
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>
          Resume job list{entries.data ? ` (${entries.data.length})` : ""}
        </CardTitle>
        <Button
          variant="outline"
          size="sm"
          disabled={entries.isFetching}
          onClick={() => void entries.refetch()}
        >
          {entries.isFetching ? "Refreshing…" : "Refresh"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          Includes hidden and offline jobs. Processing matches refresh every 3
          seconds.
        </p>
        {entries.isPending && <p role="status">Loading job list…</p>}
        {entries.error && (
          <p role="alert" className="text-red-700 dark:text-red-300">
            {entries.error.message}
          </p>
        )}
        {entries.data?.length === 0 && (
          <p>No jobs in this resume's job list.</p>
        )}
        <ul className="space-y-4">
          {entries.data?.map((entry) => (
            <li key={entry.job.id} className="space-y-2 border-t pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {entry.job.title} · {entry.job.company}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {entry.job.id}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onSelectJob(entry.job)}
                >
                  View match
                </Button>
              </div>
              <p>
                {entry.match.status}
                {entry.match.asOf && ` · as of ${entry.match.asOf}`}
                {entry.hiddenAt && " · hidden"}
                {entry.job.offline && " · offline"}
                {` · ${entry.stage ?? "inbox"}`}
              </p>
              <p className="text-muted-foreground">
                {entry.match.summary
                  ? `${entry.match.summary.met} met · ${entry.match.summary.notMet} not met · ${entry.match.summary.unknown} unknown`
                  : "No assessments yet."}
              </p>
              <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {Object.entries(entry.classifiers).map(([id, result]) => (
                  <div key={id} className="flex gap-1">
                    <dt>{id}:</dt>
                    <dd>{result.score.toFixed(3)}</dd>
                  </div>
                ))}
              </dl>
              <details>
                <summary className="cursor-pointer text-xs">
                  Full entry JSON
                </summary>
                <pre className="mt-2 max-h-96 overflow-auto rounded bg-muted p-3 text-xs">
                  {JSON.stringify(entry, null, 2)}
                </pre>
              </details>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
