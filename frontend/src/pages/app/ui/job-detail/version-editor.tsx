import { useId, useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useServerFn } from "@tanstack/react-start"
import { createResumeVersionInputSchema } from "@repo/backend/profile/schema"
import { Schema } from "effect"
import { Button } from "#components/ui/button"
import { Input } from "#components/ui/input"
import { Textarea } from "#components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { createResumeVersion } from "#pages/app/api/app.functions.ts"
import {
  jobListQueryKey,
  jobQueryKey,
  resumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import type { MatchingScope } from "@repo/backend/profile/schema"
import type { JobListItem } from "../../model/types"

const createErrors = {
  ResumeNotFound: "This resume no longer exists, so the version was not saved.",
  ResumeVersionAlreadyExists:
    "A version with this ID already exists. Cancel and edit again to save a fresh copy.",
} as const

/**
 * Edits a version's Markdown and saves the result as a new version of its resume; the shown
 * version stays as it is. Mount with the version ID as key to isolate drafts.
 */
export function VersionEditor({
  resumeId,
  versionTitle,
  markdown,
  onCancel,
  onCreated,
  jobId,
}: {
  resumeId: string
  versionTitle: string
  markdown: string
  onCancel: () => void
  /** Called once the API accepted the new version, still processing. */
  onCreated: (resumeVersionId: string) => void
  jobId: JobListItem["id"]
}) {
  const client = useQueryClient()
  const create = useServerFn(createResumeVersion)
  const [draft, setDraft] = useState(markdown)
  const [title, setTitle] = useState(`${versionTitle} Copy`)
  const [scope, setScope] = useState<MatchingScope["kind"]>("global")
  const [validationError, setValidationError] = useState("")
  // Reused by retries of one unchanged save, so a lost response cannot create a second version.
  const pending = useRef<{ requestId: string; resumeVersionId: string }>(
    undefined
  )
  const errorId = useId()
  const mutation = useMutation({
    mutationFn: async (input: { title: string; markdown: string }) => {
      pending.current ??= {
        requestId: crypto.randomUUID(),
        resumeVersionId: crypto.randomUUID(),
      }
      const result = await create({
        data: {
          ...pending.current,
          resumeId,
          title: input.title,
          source: { markdown: input.markdown },
          matchingScope:
            scope === "job" ? { kind: "job", jobId } : { kind: "global" },
        },
      })
      if (!result.ok) return result
      // The version list, Compare versions and list chips pick up the new version.
      await Promise.all(
        [resumesQueryOptions.queryKey, jobQueryKey, jobListQueryKey].map(
          (queryKey) => client.invalidateQueries({ queryKey })
        )
      )
      return result
    },
    onSuccess: (result) => {
      if (result.ok) onCreated(result.resumeVersionId)
    },
  })
  const changed = () => {
    pending.current = undefined
    mutation.reset()
  }
  const busy = mutation.isPending
  const error =
    validationError ||
    (mutation.data?.ok === false
      ? createErrors[mutation.data.error]
      : mutation.isError
        ? "This version could not be saved. Please try again."
        : "")

  return (
    <form
      aria-label="Edit as new version"
      aria-busy={busy}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        if (!/\S/.test(draft)) {
          setValidationError("Enter the resume text for this version.")
          return
        }
        try {
          const newTitle = Schema.decodeUnknownSync(
            createResumeVersionInputSchema.fields.title
          )(title)
          setValidationError("")
          mutation.mutate({ title: newTitle, markdown: draft })
        } catch {
          setValidationError(
            "Enter a version title of 1–200 characters (excluding surrounding whitespace)."
          )
        }
      }}
    >
      <Textarea
        aria-label="Resume Markdown"
        value={draft}
        disabled={busy}
        onChange={(event) => {
          setDraft(event.target.value)
          changed()
        }}
        className="min-h-0 flex-1 resize-none rounded-none border-0 px-4 py-3 font-mono text-xs leading-5 focus-visible:ring-0"
      />
      <div className="space-y-2 border-t p-3">
        <label className="flex items-center gap-2 text-sm">
          <span className="shrink-0 font-medium">Title</span>
          <Input
            value={title}
            disabled={busy}
            aria-invalid={Boolean(validationError) || undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setTitle(event.target.value)
              changed()
            }}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Use for</span>
          <Select
            items={[
              { value: "global", label: "All jobs" },
              { value: "job", label: "This job only" },
            ]}
            disabled={busy}
            value={scope}
            onValueChange={(value) => {
              if (value === "job" || value === "global") {
                setScope(value)
                changed()
              }
            }}
          >
            <SelectTrigger size="sm" aria-label="Use for">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="global">All jobs</SelectItem>
                <SelectItem value="job">This job only</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        {error && (
          <p
            id={errorId}
            role="alert"
            className="text-xs text-red-700 dark:text-red-300"
          >
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto text-xs text-muted-foreground">
            {scope === "job"
              ? "Saving re-runs analysis and 1 match."
              : "Saving re-runs analysis and matching for all jobs."}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Saving…" : "Save as new version"}
          </Button>
        </div>
      </div>
    </form>
  )
}
