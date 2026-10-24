import { useQuery } from "@tanstack/react-query"
import { cn } from "cn"
import { LoaderCircle } from "lucide-react"
import type { JobListEntry } from "@repo/backend/api/client"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import { jobEntriesQueryOptions } from "#pages/dev-ui/api/handjob.queries.ts"

/** "2026-10-14T10:42:36Z" as e.g. "14 Oct 2026", UTC. */
function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
}

/** A 0–1 score as a percentage, or a dash when not computed. */
function scoreLabel(result: { score: number } | undefined) {
  return result ? `${Math.round(result.score * 100)}%` : "–"
}

/**
 * A resume's job list: posting facts, match summary, classifier scores and triage, polled
 * while any match is processing. Selecting a row shows its match.
 */
export function JobEntriesPanel({
  resumeId,
  selectedJobId,
  onSelect,
}: {
  resumeId: string
  selectedJobId: string | undefined
  onSelect: (job: JobListEntry["job"]) => void
}) {
  const entries = useQuery(jobEntriesQueryOptions(resumeId))

  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle>
          Job list{entries.data && ` (${entries.data.length})`}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {entries.isPending ? (
          <p className="text-muted-foreground">Loading job list…</p>
        ) : entries.error ? (
          <p role="alert" className="text-red-700 dark:text-red-300">
            {entries.error.message}
          </p>
        ) : entries.data.length === 0 ? (
          <p className="text-muted-foreground">No jobs for this resume yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Job
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Posted
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Match
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Prof. / CV / Seniority
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Triage
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.data.map((entry) => (
                  <JobEntryRow
                    key={entry.job.id}
                    entry={entry}
                    selected={entry.job.id === selectedJobId}
                    onSelect={() => onSelect(entry.job)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function JobEntryRow({
  entry,
  selected,
  onSelect,
}: {
  entry: JobListEntry
  selected: boolean
  onSelect: () => void
}) {
  const { job, match, classifiers } = entry
  const triage = [
    entry.stage,
    entry.starredAt && "starred",
    entry.hiddenAt && "hidden",
    entry.seenAt ? "seen" : "new",
    entry.labelIds.length > 0 && `${entry.labelIds.length} labels`,
    entry.note && "note",
  ].filter(Boolean)

  return (
    <tr
      className={cn(
        "border-b align-top last:border-b-0",
        selected && "bg-muted",
        entry.hiddenAt && "opacity-60"
      )}
    >
      <td className="py-2 pr-4">
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          className="text-left font-medium hover:underline"
        >
          {job.title}
        </button>
        <div className="text-xs text-muted-foreground">
          {job.company} · {job.id}
          {job.offline && " · offline"}
        </div>
      </td>
      <td className="py-2 pr-4 whitespace-nowrap">
        {dateLabel(job.datePosted)}
      </td>
      <td className="py-2 pr-4 whitespace-nowrap">
        <span className="inline-flex items-center gap-1.5">
          {match.status === "processing" && (
            <LoaderCircle
              className="size-3 animate-spin"
              aria-label="Processing"
            />
          )}
          {match.summary ? (
            <span>
              <span className="block">
                Required: {match.summary.required.met} met ·{" "}
                {match.summary.required.not_met} not met ·{" "}
                {match.summary.required.unknown} unknown
              </span>
              <span className="block">
                Preferred: {match.summary.preferred.met} met ·{" "}
                {match.summary.preferred.not_met} not met ·{" "}
                {match.summary.preferred.unknown} unknown
              </span>
            </span>
          ) : match.status === "failed" ? (
            <span className="text-red-700 dark:text-red-300">
              Matching failed
            </span>
          ) : (
            "Not matched yet"
          )}
        </span>
        {match.asOf && (
          <div className="text-xs text-muted-foreground">
            as of {match.asOf}
          </div>
        )}
      </td>
      <td className="py-2 pr-4 whitespace-nowrap">
        {scoreLabel(classifiers["job-professionalism"])} /{" "}
        {scoreLabel(classifiers["cv-relevance"])} /{" "}
        {scoreLabel(classifiers["seniority-fit"])}
      </td>
      <td className="py-2 text-xs text-muted-foreground">
        {triage.join(" · ")}
      </td>
    </tr>
  )
}
