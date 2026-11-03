import { useState } from "react"
import { useIsMutating, useQuery } from "@tanstack/react-query"
import { cn } from "cn"
import { LoaderCircle } from "lucide-react"
import { DateTime } from "effect"
import type { JobListEntry } from "@repo/backend/job-search/schema"
import { Button } from "#components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import { Checkbox } from "#components/ui/checkbox"
import { createJobListPoll } from "#lib/match-discovery"
import { resumesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import {
  jobActionMutationKey,
  jobEntriesQueryOptions,
  processingPollMs,
} from "#pages/dev-ui/api/handjob.queries.ts"
import { JobActionControls } from "#pages/dev-ui/job-action-controls"
import { JobNoteEditor } from "#pages/dev-ui/job-note-editor"

/** e.g. "14 Oct 2026", UTC. */
function dateLabel(dateTime: DateTime.Utc) {
  return DateTime.toDate(dateTime).toLocaleDateString("en-GB", {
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
 * The user's job list with the selected resume's matches, and persisted job actions (shared by
 * all resumes); polled while any match is processing. Selecting a row shows its match and
 * single-job controls; checks target bulk actions.
 */
/** Polls the job list while matches may still appear. */
const jobListPoll = createJobListPoll(processingPollMs)

export function JobEntriesPanel({
  resumeId,
  selectedJobId,
  onSelect,
  noteDraft,
  onNoteDraftChange,
}: {
  resumeId: string
  selectedJobId: string | undefined
  onSelect: (job: JobListEntry["job"]) => void
  noteDraft: string | undefined
  onNoteDraftChange: (draft: string | undefined) => void
}): React.JSX.Element {
  const resumes = useQuery(resumesQueryOptions).data
  const entries = useQuery({
    ...jobEntriesQueryOptions(),
    refetchInterval: (query) =>
      jobListPoll(
        query.state.data?.map((entry) => ({
          jobId: entry.job.id,
          matches: entry.matches,
          processing: entry.matches.some(
            (match) => match.status === "processing"
          ),
        })),
        resumes
      ),
  })
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  const [checked, setChecked] = useState(new Set<string>())
  const checkedIds =
    entries.data
      ?.filter((entry) => checked.has(entry.job.id))
      .map((entry) => entry.job.id) ?? []
  const selectedEntry = entries.data?.find(
    (entry) => entry.job.id === selectedJobId
  )
  const allChecked = Boolean(
    entries.data?.length && checkedIds.length === entries.data.length
  )

  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle>
          Job list{entries.data && ` (${entries.data.length})`}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {entries.error && (
          <div role="alert" className="text-red-700 dark:text-red-300">
            {entries.data ? "Failed to refresh job list: " : ""}
            {entries.error.message}
            <Button
              size="sm"
              variant="outline"
              onClick={() => void entries.refetch()}
            >
              Retry read
            </Button>
          </div>
        )}
        {entries.isPending ? (
          <p className="text-muted-foreground">Loading job list…</p>
        ) : !entries.data ? null : entries.data.length === 0 ? (
          <p className="text-muted-foreground">No jobs yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="py-2 pr-4">
                    <Checkbox
                      aria-label="Check all jobs"
                      checked={allChecked}
                      disabled={writing}
                      indeterminate={checkedIds.length > 0 && !allChecked}
                      onCheckedChange={(on) =>
                        setChecked(
                          new Set(
                            on ? entries.data.map((entry) => entry.job.id) : []
                          )
                        )
                      }
                    />
                  </th>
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
                    State
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.data.map((entry) => (
                  <JobEntryRow
                    key={entry.job.id}
                    entry={entry}
                    resumeId={resumeId}
                    selected={entry.job.id === selectedJobId}
                    checked={checked.has(entry.job.id)}
                    disabled={writing}
                    onCheckedChange={(on) =>
                      setChecked((current) => {
                        const next = new Set(current)
                        if (on) next.add(entry.job.id)
                        else next.delete(entry.job.id)
                        return next
                      })
                    }
                    onSelect={() => onSelect(entry.job)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {checkedIds.length > 0 && (
          <section
            aria-label="Checked job actions"
            className="space-y-3 border p-4"
          >
            <h3 className="font-semibold">
              Checked jobs ({checkedIds.length})
            </h3>
            <JobActionControls
              key={JSON.stringify(checkedIds)}
              jobIds={checkedIds}
            />
          </section>
        )}
        {selectedEntry && (
          <section
            key={selectedEntry.job.id}
            aria-label="Selected job actions"
            className="space-y-4 border p-4"
          >
            <h3 className="font-semibold">
              Job actions: {selectedEntry.job.title}
            </h3>
            <JobActionControls jobIds={[selectedEntry.job.id]} />
            <JobNoteEditor
              entry={selectedEntry}
              draft={noteDraft}
              onDraftChange={onNoteDraftChange}
            />
          </section>
        )}
      </CardContent>
    </Card>
  )
}

function JobEntryRow({
  entry,
  resumeId,
  selected,
  checked,
  disabled,
  onCheckedChange,
  onSelect,
}: {
  entry: JobListEntry
  resumeId: string
  selected: boolean
  checked: boolean
  disabled: boolean
  onCheckedChange: (checked: boolean) => void
  onSelect: () => void
}) {
  const { job } = entry
  const match = entry.matches.find((item) => item.resumeId === resumeId)
  const classifiers = { ...entry.jobClassifiers, ...match?.classifiers }
  const stateLabels = [
    entry.stage,
    entry.starredAt && "starred",
    entry.trashedAt && "trashed",
    entry.seenAt ? "seen" : "new",
    entry.labelIds.length > 0 && `${entry.labelIds.length} labels`,
    entry.note && "note",
  ].filter(Boolean)

  return (
    <tr
      className={cn(
        "border-b align-top last:border-b-0",
        selected && "bg-muted",
        entry.trashedAt && "opacity-60"
      )}
    >
      <td className="py-2 pr-4">
        <Checkbox
          aria-label={`Check ${job.title}`}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
      </td>
      <td className="py-2 pr-4">
        <button
          type="button"
          disabled={disabled}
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
          {match?.status === "processing" && (
            <LoaderCircle
              className="size-3 animate-spin"
              aria-label="Processing"
            />
          )}
          {match?.summary ? (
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
          ) : match?.status === "failed" ? (
            <span className="text-red-700 dark:text-red-300">
              Matching failed
            </span>
          ) : (
            "Not matched yet"
          )}
        </span>
        {match?.asOf && (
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
        {stateLabels.join(" · ")}
      </td>
    </tr>
  )
}
