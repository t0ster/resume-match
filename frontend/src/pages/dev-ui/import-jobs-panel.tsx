import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { cn } from "cn"
import { LoaderCircle } from "lucide-react"
import { DateTime } from "effect"
import type { ImportBatch } from "@repo/backend/pipeline/schema"
import { Button } from "#components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import { Field, FieldLabel } from "#components/ui/field"
import { Textarea } from "#components/ui/textarea"
import { devUiQueryKey } from "#pages/dev-ui/api/jobs.queries.ts"
import { importUrls } from "#pages/dev-ui/api/imports.functions.ts"
import { importsQueryOptions } from "#pages/dev-ui/api/imports.queries.ts"

type ImportOutcome = ImportBatch["urls"][number]

/** Status shown by a badge; a batch shows "pending" while any URL is. */
type BadgeStatus = ImportOutcome["status"]

/** A batch is complete once no URL is pending. */
const isComplete = (batch: ImportBatch) =>
  batch.urls.every((outcome) => outcome.status !== "pending")

/** Lines of the textarea that are http(s) URLs; undefined when any other line is not empty. */
function parseUrls(text: string): Array<string> | undefined {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
  const urls = lines.filter(
    (line) => URL.canParse(line) && /^https?:/.test(line)
  )
  return urls.length === lines.length ? urls : undefined
}

/**
 * Imports job and Djinni search URLs into the development user's ready resumes and lists recent import batches,
 * polled while any URL is pending, with each URL's outcome.
 */
export function ImportJobsPanel() {
  const queryClient = useQueryClient()
  const imports = useQuery(importsQueryOptions)
  const [text, setText] = useState("")
  const [error, setError] = useState("")
  const batchId = useRef<string>(undefined)

  const importMutation = useMutation({
    mutationFn: (urls: Array<string>) => {
      batchId.current ??= crypto.randomUUID()
      return importUrls({ data: { batchId: batchId.current, urls } })
    },
    onSuccess: async () => {
      batchId.current = undefined
      setText("")
      await queryClient.invalidateQueries({
        queryKey: importsQueryOptions.queryKey,
      })
    },
  })

  // Completed batches may have added jobs. Refresh job lists whenever a batch is first seen
  // complete, including one that completed before any poll saw it pending; batches already
  // complete at the first load are known.
  const finishedIds = useRef<Set<string>>(undefined)
  useEffect(() => {
    if (!imports.data) return
    const finished = imports.data
      .filter(isComplete)
      .map((batch) => batch.batchId)
    const known = finishedIds.current
    if (known && finished.some((id) => !known.has(id))) {
      void queryClient.invalidateQueries({ queryKey: devUiQueryKey })
    }
    finishedIds.current = new Set(finished)
  }, [imports.data, queryClient])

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
            const urls = parseUrls(text)
            if (!urls?.length) {
              setError("Enter one http(s) job or search URL per line.")
              return
            }
            setError("")
            importMutation.mutate(urls)
          }}
        >
          <p className="text-muted-foreground">
            Imported jobs are matched against your ready resumes; resumes still
            processing are matched once ready.
          </p>
          <Field>
            <FieldLabel htmlFor="import-urls">
              Job or Djinni search URLs, one per line
            </FieldLabel>
            <Textarea
              id="import-urls"
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                batchId.current = undefined
              }}
              placeholder={
                "https://djinni.co/jobs/123456-…\nhttps://djinni.co/jobs/?primary_keyword=…"
              }
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error ? "import-urls-error" : undefined}
              className="font-mono text-xs"
            />
          </Field>
          {(error || importMutation.error) && (
            <p
              id="import-urls-error"
              role="alert"
              className="text-red-700 dark:text-red-300"
            >
              {error || importMutation.error?.message}
            </p>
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
          <ul className="space-y-4" aria-label="Import batches">
            {imports.data.map((batch) => (
              <ImportBatchRow key={batch.batchId} batch={batch} />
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

function ImportBatchRow({ batch }: { batch: ImportBatch }) {
  const count = (status: ImportOutcome["status"]) =>
    batch.urls.filter((outcome) => outcome.status === status).length
  const complete = isComplete(batch)

  return (
    <li
      className="space-y-2 border-t pt-4"
      aria-label={`Import ${batch.batchId}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={complete ? "imported" : "pending"}>
          {complete ? "Completed" : "Running"}
        </StatusBadge>
        <span>
          Jobs {count("imported")}/{batch.urls.length} imported
          {count("failed") > 0 && ` · ${count("failed")} failed`}
        </span>
        <time
          dateTime={DateTime.formatIso(batch.createdAt)}
          className="text-xs text-muted-foreground"
        >
          {submittedLabel(batch.createdAt)}
        </time>
        <span className="font-mono text-xs text-muted-foreground">
          {batch.batchId}
        </span>
      </div>
      <ul className="space-y-1.5">
        {batch.urls.map((outcome) => (
          <ImportOutcomeRow key={outcome.url.href} outcome={outcome} />
        ))}
      </ul>
    </li>
  )
}

function ImportOutcomeRow({ outcome }: { outcome: ImportOutcome }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
      <StatusBadge status={outcome.status}>
        {outcome.status === "pending"
          ? "Importing"
          : outcome.status === "imported"
            ? "Imported"
            : "Failed"}
      </StatusBadge>
      <a
        href={outcome.url.href}
        target="_blank"
        rel="noreferrer"
        className="break-all hover:underline"
      >
        {outcome.url.href}
      </a>
      {outcome.status === "imported" && (
        <span className="text-muted-foreground">{outcome.jobId}</span>
      )}
      {outcome.status === "failed" && (
        <span className="text-red-700 dark:text-red-300">{outcome.error}</span>
      )}
    </li>
  )
}

function StatusBadge({
  status,
  children,
}: {
  status: BadgeStatus
  children: React.ReactNode
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
        status === "imported" &&
          "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
        status === "pending" &&
          "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
        status === "failed" &&
          "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200"
      )}
    >
      {status === "pending" && (
        <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
      )}
      {children}
    </span>
  )
}
