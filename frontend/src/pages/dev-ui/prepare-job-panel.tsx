import { useRef, useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { LoaderCircle } from "lucide-react"
import { Button } from "#components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import { Field, FieldLabel } from "#components/ui/field"
import { Input } from "#components/ui/input"
import { prepareJob } from "#pages/dev-ui/api/prepare.functions.ts"

/**
 * Prepares the job at a URL without a user or matching: finds or fetches it, then computes its
 * structured job and job classifier results. Returns once the preparation is submitted.
 */
export function PrepareJobPanel() {
  const [url, setUrl] = useState("")
  const [error, setError] = useState("")
  const [submittedUrl, setSubmittedUrl] = useState("")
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
      setSubmittedUrl(request.url)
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

        {submittedUrl && (
          <p role="status" className="text-muted-foreground">
            Started preparing{" "}
            <span className="font-mono text-xs break-all">{submittedUrl}</span>.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
