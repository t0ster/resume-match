import { useState } from "react"
import {
  useInfiniteQuery,
  useIsMutating,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { cn } from "cn"
import { LoaderCircle } from "lucide-react"
import { DateTime } from "effect"
import type { JobEntry } from "@repo/backend/job-list/schema"
import { Button } from "#components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import { Checkbox } from "#components/ui/checkbox"
import {
  createJobListPoll,
  discoveryProgress,
  missingMatchClassifiers,
  useRestartOnFocus,
} from "#lib/match-discovery"
import { resumesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import {
  jobActionMutationKey,
  jobEntriesQueryOptions,
  jobQueryOptions,
  processingPollMs,
} from "#pages/dev-ui/api/jobs.queries.ts"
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

/** Loaded pages beyond this stop polling. */
const maxPolledPages = 4

export function JobEntriesPanel({
  resumeId,
  selectedJobId,
  onSelect,
  noteDraft,
  onNoteDraftChange,
}: {
  resumeId: string
  selectedJobId: JobEntry["jobId"] | undefined
  onSelect: (entry: Pick<JobEntry, "jobId" | "posting">) => void
  noteDraft: string | undefined
  onNoteDraftChange: (draft: string | undefined) => void
}): React.JSX.Element {
  const queryClient = useQueryClient()
  const resumes = useQuery(resumesQueryOptions).data
  const pages = useInfiniteQuery({
    ...jobEntriesQueryOptions(),
    refetchInterval: (query) => {
      // Every poll reads every loaded page again: past the cutoff, Refresh reads page one.
      if ((query.state.data?.pages.length ?? 0) > maxPolledPages) return false
      const counts = query.state.data?.pages[0]?.counts ?? undefined
      const unclassified = (query.state.data?.pages ?? [])
        .flatMap((page) => page.items.flatMap((entry) => entry.matches))
        .reduce(
          (sum, match) =>
            sum +
            (match.assessmentStatus === "ready"
              ? missingMatchClassifiers(match.classifiers)
              : 0),
          0
        )
      return jobListPoll(
        discoveryProgress(
          counts && {
            ...counts,
            resumeTotals: counts.resumes.map(({ total }) => total),
          },
          resumes,
          "dev-ui",
          unclassified
        )
      )
    },
  })
  const seen = new Set<string>()
  const loaded = pages.data?.pages
    .flatMap((page) => page.items)
    .filter((entry) => !seen.has(entry.jobId) && Boolean(seen.add(entry.jobId)))
  const counts = pages.data?.pages[0]?.counts
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  /** Synchronous: no read starts while a job write is pending. */
  const canRead = () =>
    queryClient.isMutating({ mutationKey: jobActionMutationKey }) === 0
  useRestartOnFocus(() => {
    jobListPoll.reset()
    if (canRead())
      void queryClient.invalidateQueries({
        queryKey: jobEntriesQueryOptions().queryKey,
      })
  })
  const [checked, setChecked] = useState(new Set<string>())
  const checkedIds =
    loaded
      ?.filter((entry) => checked.has(entry.jobId))
      .map((entry) => entry.jobId) ?? []
  const loadedSelection = loaded?.find((entry) => entry.jobId === selectedJobId)
  // A selected job outside the loaded pages is read on its own.
  const selectedJob = useQuery({
    ...jobQueryOptions(selectedJobId ?? ("" as JobEntry["jobId"])),
    enabled: selectedJobId !== undefined && !loadedSelection,
  }).data
  const selected = loadedSelection
    ? {
        jobId: loadedSelection.jobId,
        title: loadedSelection.posting.title,
        note: loadedSelection.note,
      }
    : selectedJob && selectedJob.jobId === selectedJobId
      ? {
          jobId: selectedJob.jobId,
          title: selectedJob.posting.title,
          note: selectedJob.note,
        }
      : undefined
  const allChecked = Boolean(
    loaded?.length && checkedIds.length === loaded.length
  )

  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle>
          Job list{loaded && counts && ` (${loaded.length}/${counts.all})`}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {pages.error && (
          <div role="alert" className="text-red-700 dark:text-red-300">
            {pages.data ? "Failed to read job list: " : ""}
            {pages.error.message}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void (pages.isFetchNextPageError
                  ? pages.fetchNextPage()
                  : pages.refetch())
              }
            >
              Retry read
            </Button>
          </div>
        )}
        {pages.isPending ? (
          <p className="text-muted-foreground">Loading job list…</p>
        ) : !loaded ? null : loaded.length === 0 ? (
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
                          new Set(on ? loaded.map((entry) => entry.jobId) : [])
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
                {loaded.map((entry) => (
                  <JobEntryRow
                    key={entry.jobId}
                    entry={entry}
                    resumeId={resumeId}
                    selected={entry.jobId === selectedJobId}
                    checked={checked.has(entry.jobId)}
                    disabled={writing}
                    onCheckedChange={(on) =>
                      setChecked((current) => {
                        const next = new Set(current)
                        if (on) next.add(entry.jobId)
                        else next.delete(entry.jobId)
                        return next
                      })
                    }
                    onSelect={() => onSelect(entry)}
                  />
                ))}
              </tbody>
            </table>
            {(pages.data?.pages.length ?? 0) > maxPolledPages && (
              <Button
                size="sm"
                variant="outline"
                className="mt-2 mr-2"
                disabled={writing}
                onClick={() => {
                  if (!canRead()) return
                  jobListPoll.reset()
                  void queryClient.resetQueries({
                    queryKey: jobEntriesQueryOptions().queryKey,
                  })
                }}
              >
                Refresh
              </Button>
            )}
            {pages.hasNextPage && (
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                disabled={pages.isFetchingNextPage}
                onClick={() => void pages.fetchNextPage()}
              >
                {pages.isFetchingNextPage ? "Loading more…" : "Load more"}
              </Button>
            )}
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
        {selected && (
          <section
            key={selected.jobId}
            aria-label="Selected job actions"
            className="space-y-4 border p-4"
          >
            <h3 className="font-semibold">Job actions: {selected.title}</h3>
            <JobActionControls jobIds={[selected.jobId]} />
            <JobNoteEditor
              jobId={selected.jobId}
              note={selected.note}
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
  entry: JobEntry
  resumeId: string
  selected: boolean
  checked: boolean
  disabled: boolean
  onCheckedChange: (checked: boolean) => void
  onSelect: () => void
}) {
  const { posting: job } = entry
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
          {job.company} · {entry.jobId}
          {job.offline && " · offline"}
        </div>
      </td>
      <td className="py-2 pr-4 whitespace-nowrap">
        {dateLabel(job.datePosted)}
      </td>
      <td className="py-2 pr-4 whitespace-nowrap">
        <span className="inline-flex items-center gap-1.5">
          {match?.assessmentStatus === "processing" && (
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
          ) : match?.assessmentStatus === "failed" ? (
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
