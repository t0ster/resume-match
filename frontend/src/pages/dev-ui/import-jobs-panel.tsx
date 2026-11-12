import { useEffect, useRef, useState } from "react"
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { cn } from "cn"
import { LoaderCircle } from "lucide-react"
import { DateTime } from "effect"
import type {
  ImportPage,
  ImportSummary,
  PageCounts,
} from "@repo/backend/pipeline/schema"
import { Button } from "#components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import { Field, FieldLabel } from "#components/ui/field"
import { Textarea } from "#components/ui/textarea"
import { devUiQueryKey } from "#pages/dev-ui/api/jobs.queries.ts"
import {
  retryImport,
  startImport,
  stopImport,
} from "#pages/dev-ui/api/imports.functions.ts"
import {
  importPagesQueryOptions,
  importsQueryKey,
  importsQueryOptions,
  runningPollMs,
} from "#pages/dev-ui/api/imports.queries.ts"

/** The textarea's non-empty lines, and those that are not http(s) URLs. */
function parseLines(text: string) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
  return {
    lines,
    invalid: lines.filter(
      (line) => !(URL.canParse(line) && /^https?:/.test(line))
    ),
  }
}

/**
 * Imports job pages and index pages (e.g. Djinni searches) for the development user and lists
 * the newest imports, polled while any is running, with each seed's progress and pages.
 */
export function ImportJobsPanel() {
  const queryClient = useQueryClient()
  const imports = useQuery(importsQueryOptions)
  const [text, setText] = useState("")
  const [badLines, setBadLines] = useState<ReadonlyArray<string>>([])
  const importId = useRef<string>(undefined)

  const importMutation = useMutation({
    mutationFn: (urls: Array<string>) => {
      importId.current ??= crypto.randomUUID()
      return startImport({ data: { importId: importId.current, urls } })
    },
    onSuccess: async ({ unsupportedUrls }) => {
      if (unsupportedUrls.length > 0) {
        setBadLines(unsupportedUrls)
        return
      }
      importId.current = undefined
      setText("")
      await queryClient.invalidateQueries({ queryKey: importsQueryKey })
    },
  })

  // Finished imports may have added jobs: refresh job lists whenever an import is first seen
  // finished, including one that finished before any poll saw it running; imports already
  // finished at the first load are known. A retried import is forgotten, so its end counts again.
  const finishedIds = useRef<Set<string>>(undefined)
  useEffect(() => {
    if (!imports.data) return
    const finished = imports.data
      .filter((summary) => summary.status === "finished")
      .map((summary) => summary.importId)
    const known = finishedIds.current
    const newlyFinished = known ? finished.filter((id) => !known.has(id)) : []
    if (newlyFinished.length > 0) {
      void queryClient.invalidateQueries({ queryKey: devUiQueryKey })
      // Open page lists stop polling once finished: read them once more.
      for (const id of newlyFinished) {
        void queryClient.invalidateQueries({
          queryKey: [...importsQueryKey, id],
        })
      }
    }
    finishedIds.current = new Set(finished)
  }, [imports.data, queryClient])
  const forget = (id: string) => finishedIds.current?.delete(id)

  const error =
    badLines.length > 0 ? (
      <>
        Unsupported lines: not a job page or index page of a supported site:
        <ul className="mt-1 list-disc pl-5 font-mono text-xs">
          {badLines.map((line) => (
            <li key={line} className="break-all">
              {line}
            </li>
          ))}
        </ul>
      </>
    ) : (
      importMutation.error?.message
    )

  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle>Import jobs</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6 text-sm">
        <form
          noValidate
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            const { lines, invalid } = parseLines(text)
            if (lines.length === 0) {
              setBadLines([])
              importMutation.reset()
              return
            }
            if (invalid.length > 0) {
              setBadLines(invalid)
              return
            }
            setBadLines([])
            importMutation.mutate(lines)
          }}
        >
          <p className="text-muted-foreground">
            Imported jobs are matched against your ready resumes; resumes still
            processing are matched once ready.
          </p>
          <Field>
            <FieldLabel htmlFor="import-urls">
              Job pages and index pages (e.g. Djinni searches), one per line
            </FieldLabel>
            <Textarea
              id="import-urls"
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                importId.current = undefined
              }}
              placeholder={
                "https://djinni.co/jobs/123456-…\nhttps://djinni.co/jobs/?primary_keyword=…"
              }
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error ? "import-urls-error" : undefined}
              className="font-mono text-xs"
            />
          </Field>
          {error && (
            <div
              id="import-urls-error"
              role="alert"
              className="text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}
          <Button type="submit" disabled={importMutation.isPending}>
            {importMutation.isPending && (
              <LoaderCircle
                className="size-4 animate-spin"
                aria-hidden="true"
              />
            )}
            Import
          </Button>
        </form>

        {imports.isPending ? (
          <p className="text-muted-foreground">Loading imports…</p>
        ) : imports.error ? (
          <p role="alert" className="text-red-700 dark:text-red-300">
            {imports.error.message}
          </p>
        ) : imports.data.length === 0 ? (
          <p className="text-muted-foreground">No imports yet.</p>
        ) : (
          <ul className="space-y-4" aria-label="Imports">
            {imports.data.map((summary) => (
              <ImportRow
                key={summary.importId}
                summary={summary}
                onRetry={() => forget(summary.importId)}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/** e.g. "23 Oct, 02:41", in the viewer's time zone. */
function submittedLabel(dateTime: DateTime.Utc) {
  return DateTime.toDate(dateTime).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })
}

/** e.g. "3 new · 1 already imported · 2 index pages read · 1 failed · 4 queued". */
function countsLabel(counts: PageCounts) {
  return [
    `${counts.jobNew} new`,
    `${counts.jobAlreadyImported} already imported`,
    `${counts.indexDone} index pages read`,
    counts.failed > 0 && `${counts.failed} failed`,
    counts.queued > 0 && `${counts.queued} queued`,
  ]
    .filter(Boolean)
    .join(" · ")
}

function ImportRow({
  summary,
  onRetry,
}: {
  summary: ImportSummary
  onRetry: () => void
}) {
  const queryClient = useQueryClient()
  const running = summary.status === "running"
  const ref = { importId: summary.importId }
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: importsQueryKey })
  const retry = useMutation({
    mutationFn: () => retryImport({ data: ref }),
    // Forgotten only once requeued, so a poll before that cannot record it finished again.
    onSuccess: () => {
      onRetry()
      return refresh()
    },
    onError: refresh,
  })
  const stop = useMutation({
    mutationFn: () => stopImport({ data: ref }),
    onSettled: refresh,
  })
  const actionError = retry.error ?? stop.error

  return (
    <li
      className="space-y-2 border-t pt-4"
      aria-label={`Import ${summary.importId}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={running ? "queued" : "done"}>
          {running ? "Running" : "Finished"}
        </StatusBadge>
        <span>{countsLabel(summary.counts)}</span>
        <time
          dateTime={DateTime.formatIso(summary.createdAt)}
          className="text-xs text-muted-foreground"
        >
          {submittedLabel(summary.createdAt)}
        </time>
        <span className="font-mono text-xs text-muted-foreground">
          {summary.importId}
        </span>
        {summary.counts.failed > 0 && (
          <Button
            size="sm"
            variant="outline"
            disabled={retry.isPending}
            onClick={() => retry.mutate()}
          >
            Retry {summary.counts.failed} failed
          </Button>
        )}
        {running && (
          <Button
            size="sm"
            variant="outline"
            disabled={stop.isPending}
            onClick={() => stop.mutate()}
          >
            Stop
          </Button>
        )}
      </div>
      {actionError && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-300">
          {actionError.message}
        </p>
      )}
      <ul className="space-y-3">
        {summary.seeds.map((seed) => (
          <SeedRow
            key={seed.page.key}
            importId={summary.importId}
            seed={seed}
            running={running}
          />
        ))}
      </ul>
    </li>
  )
}

function SeedRow({
  importId,
  seed,
  running,
}: {
  importId: ImportSummary["importId"]
  seed: ImportSummary["seeds"][number]
  running: boolean
}) {
  const [open, setOpen] = useState(false)
  const isIndex = seed.page.kind === "index"
  return (
    <li className="space-y-1">
      <PageLine page={seed.page} />
      {isIndex && (
        <div className="flex flex-wrap items-center gap-2 pl-4 text-xs text-muted-foreground">
          <span>Found: {countsLabel(seed.counts)}</span>
          <Button
            size="xs"
            variant="ghost"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide pages" : "Show pages"}
          </Button>
        </div>
      )}
      {open && (
        <SeedPages
          importId={importId}
          seedKey={seed.page.key}
          running={running}
        />
      )}
    </li>
  )
}

/** The pages found from a seed, in discovery order; refetched while the import runs. */
function SeedPages({
  importId,
  seedKey,
  running,
}: {
  importId: ImportSummary["importId"]
  seedKey: string
  running: boolean
}) {
  const pages = useInfiniteQuery({
    ...importPagesQueryOptions(importId, seedKey),
    refetchInterval: running ? runningPollMs : false,
  })
  if (pages.isPending)
    return <p className="pl-4 text-xs text-muted-foreground">Loading pages…</p>
  if (pages.error)
    return (
      <p role="alert" className="pl-4 text-xs text-red-700 dark:text-red-300">
        {pages.error.message}
      </p>
    )
  const items = pages.data.pages.flatMap((page) => page.items)
  return (
    <div className="space-y-1 pl-4">
      <ul className="space-y-1">
        {items.map((page) => (
          <li key={page.key}>
            <PageLine page={page} />
          </li>
        ))}
      </ul>
      {pages.hasNextPage && (
        <Button
          size="xs"
          variant="outline"
          disabled={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
        >
          Show more
        </Button>
      )}
    </div>
  )
}

/** One import page: its kind, URL and outcome. */
function PageLine({ page }: { page: ImportPage }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
      <StatusBadge status={page.status}>
        {page.status === "queued"
          ? "Queued"
          : page.status === "failed"
            ? "Failed"
            : page.kind === "index"
              ? "Read"
              : page.isNew
                ? "New"
                : "Already imported"}
      </StatusBadge>
      <span className="text-muted-foreground">{page.kind}</span>
      <a
        href={page.url.href}
        target="_blank"
        rel="noreferrer"
        className="break-all hover:underline"
      >
        {page.url.href}
      </a>
      {page.status === "done" && page.kind === "job" && (
        <span className="text-muted-foreground">{page.jobId}</span>
      )}
      {page.status === "done" && page.kind === "index" && (
        <span className="text-muted-foreground">
          {page.linksFound} links · {page.linksAdded} new to this import
        </span>
      )}
      {page.status === "failed" && (
        <span className="text-red-700 dark:text-red-300">{page.error}</span>
      )}
    </div>
  )
}

function StatusBadge({
  status,
  children,
}: {
  status: ImportPage["status"]
  children: React.ReactNode
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
        status === "done" &&
          "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
        status === "queued" &&
          "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
        status === "failed" &&
          "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200"
      )}
    >
      {status === "queued" && (
        <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
      )}
      {children}
    </span>
  )
}
