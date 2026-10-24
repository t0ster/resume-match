import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { cn } from "cn"
import { LoaderCircle } from "lucide-react"
import type { JobPreparation, PrepareJobResult } from "@repo/backend/api/client"
import { Button } from "#components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import { Field, FieldLabel } from "#components/ui/field"
import { Input } from "#components/ui/input"
import { handjobQueryKey } from "#pages/dev-ui/api/handjob.queries.ts"
import { prepareJob } from "#pages/dev-ui/api/prepare.functions.ts"
import {
  jobPreparationQueryOptions,
  prepareJobResultQueryOptions,
} from "#pages/dev-ui/api/prepare.queries.ts"

/** One submitted preparation: its request ID and URL. */
type PrepareRequest = { requestId: string; url: string }

/**
 * Prepares the job at a URL without a user or matching: finds or fetches it, then computes its
 * structured job and job classifier results. Lists this page's requests, newest first, each
 * polled while pending, with the prepared job.
 */
export function PrepareJobPanel() {
  const [url, setUrl] = useState("")
  const [error, setError] = useState("")
  const [requests, setRequests] = useState<Array<PrepareRequest>>([])
  const requestId = useRef<string>(undefined)

  const prepareMutation = useMutation({
    mutationFn: (jobUrl: string) => {
      requestId.current ??= crypto.randomUUID()
      const request = { requestId: requestId.current, url: jobUrl }
      return prepareJob({ data: request }).then(() => request)
    },
    onSuccess: (request) => {
      requestId.current = undefined
      setUrl("")
      setRequests((items) => [
        request,
        ...items.filter((item) => item.requestId !== request.requestId),
      ])
    },
  })

  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle>Prepare job</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6 text-sm">
        <form
          noValidate
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            const jobUrl = url.trim()
            if (!URL.canParse(jobUrl) || !/^https?:/.test(jobUrl)) {
              setError("Enter one http(s) job URL.")
              return
            }
            setError("")
            prepareMutation.mutate(jobUrl)
          }}
        >
          <p className="text-muted-foreground">
            Fetches the job and computes its structured job and job classifier
            results, without matching. Stored results are reused.
          </p>
          <Field>
            <FieldLabel htmlFor="prepare-url">Job URL</FieldLabel>
            <Input
              id="prepare-url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value)
                requestId.current = undefined
              }}
              placeholder="https://djinni.co/jobs/…"
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error ? "prepare-url-error" : undefined}
              className="font-mono text-xs"
            />
          </Field>
          {(error || prepareMutation.error) && (
            <p
              id="prepare-url-error"
              role="alert"
              className="text-red-700 dark:text-red-300"
            >
              {error || prepareMutation.error?.message}
            </p>
          )}
          <Button type="submit" disabled={prepareMutation.isPending}>
            {prepareMutation.isPending && (
              <LoaderCircle
                className="size-4 animate-spin"
                aria-hidden="true"
              />
            )}
            Prepare
          </Button>
        </form>

        {requests.length > 0 && (
          <ul className="space-y-4" aria-label="Preparation requests">
            {requests.map((request) => (
              <PrepareRequestRow key={request.requestId} request={request} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function PrepareRequestRow({ request }: { request: PrepareRequest }) {
  const queryClient = useQueryClient()
  const result = useQuery(prepareJobResultQueryOptions(request.requestId))
  const status = result.data?.status

  // A prepared job may be new: refresh the job picker once the request settles.
  useEffect(() => {
    if (status === "ready") {
      void queryClient.invalidateQueries({ queryKey: handjobQueryKey })
    }
  }, [status, queryClient])

  return (
    <li className="space-y-2 border-t pt-4">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
        <ResultBadge status={status ?? "pending"} />
        <a
          href={request.url}
          target="_blank"
          rel="noreferrer"
          className="break-all hover:underline"
        >
          {request.url}
        </a>
        <span className="font-mono text-muted-foreground">
          {request.requestId}
        </span>
      </div>
      {result.error ? (
        <p role="alert" className="text-red-700 dark:text-red-300">
          {result.error.message}
        </p>
      ) : result.data?.status === "failed" ? (
        <p role="alert" className="text-red-700 dark:text-red-300">
          {result.data.error}
        </p>
      ) : result.data?.status === "ready" ? (
        <PreparedJob jobId={result.data.jobId} />
      ) : null}
    </li>
  )
}

function PreparedJob({ jobId }: { jobId: string }) {
  const preparation = useQuery(jobPreparationQueryOptions(jobId))
  if (preparation.isPending) {
    return <p className="text-muted-foreground">Loading job…</p>
  }
  if (preparation.error) {
    return (
      <p role="alert" className="text-red-700 dark:text-red-300">
        {preparation.error.message}
      </p>
    )
  }
  return <JobPreparationDetails job={preparation.data} />
}

function JobPreparationDetails({ job }: { job: JobPreparation }) {
  const { structured, classifierResults } = job
  const professionalism = classifierResults["job-professionalism"]
  const extended = classifierResults["job-professionalism-extended"]

  return (
    <div className="space-y-3">
      <p>
        <span className="font-medium">{job.title}</span> · {job.company} ·{" "}
        <span className="font-mono text-xs text-muted-foreground">
          {job.id}
        </span>
      </p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Job professionalism</dt>
        <dd>
          {professionalism ? score(professionalism.score) : "Not computed"}
        </dd>
        <dt className="text-muted-foreground">Extended</dt>
        <dd>
          {extended
            ? `${score(extended.score)} · ${Object.entries(extended.aspects)
                .map(
                  ([aspect, { score: value }]) => `${aspect} ${score(value)}`
                )
                .join(", ")}`
            : "Not computed"}
        </dd>
      </dl>
      {structured && (
        <details>
          <summary className="cursor-pointer">
            Structured job: {structured.criterions.length} criteria
          </summary>
          <ol className="mt-2 space-y-2 text-xs">
            {structured.criterions.map((criterion) => (
              <li key={criterion.id} className="space-y-0.5">
                <p>
                  <span className="text-muted-foreground">
                    {criterion.importance}
                  </span>{" "}
                  {criterion.description}
                </p>
                <ul className="text-muted-foreground">
                  {criterion.evidenceIds.map((id) => (
                    <li key={id}>
                      <span className="font-mono">{id}</span>{" "}
                      {Object.hasOwn(structured.evidence, id)
                        ? structured.evidence[id].quote
                        : "Job evidence unavailable."}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}

/** A 0–1 classifier score with two decimals. */
function score(value: number) {
  return value.toFixed(2)
}

const resultLabels: Record<PrepareJobResult["status"], string> = {
  pending: "Preparing",
  ready: "Prepared",
  failed: "Failed",
}

function ResultBadge({ status }: { status: PrepareJobResult["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
        status === "ready" &&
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
      {resultLabels[status]}
    </span>
  )
}
