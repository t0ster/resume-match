import { useId, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useServerFn } from "@tanstack/react-start"
import { Button } from "#components/ui/button"
import { Textarea } from "#components/ui/textarea"
import { updateResumeVersion } from "#pages/app/api/app.functions.ts"
import {
  appQueryKey,
  resumePreviewQueryKey,
  resumeVersionQueryOptions,
} from "#pages/app/api/app.queries.ts"
import type { JobListItem } from "../../model/types"
import {
  UseForSelect,
  type VersionUse,
  versionUseFields,
  versionUseHint,
} from "./use-for-select"

const saveErrors = {
  ResumeVersionNotFound: "This version no longer exists.",
  ResumeVersionNotEditable: "Only a ready non-matchable version can be edited.",
} as const

/**
 * Edits a non-matchable version's Markdown in place; the last save wins. Saving it for matching
 * (this job or all jobs) makes it matchable for good: it is analyzed and matched, and its text is
 * then fixed. Mount with the version ID as key to isolate drafts.
 */
export function NonMatchableEditor({
  resumeVersionId,
  markdown,
  jobId,
  onDone,
}: {
  resumeVersionId: string
  markdown: string
  jobId: JobListItem["id"]
  /** Called on Cancel and once a save is stored. */
  onDone: () => void
}) {
  const client = useQueryClient()
  const update = useServerFn(updateResumeVersion)
  const [draft, setDraft] = useState(markdown)
  const [use, setUse] = useState<VersionUse>("export")
  const [validationError, setValidationError] = useState("")
  const errorId = useId()
  const mutation = useMutation({
    mutationFn: async (input: { markdown: string; use: VersionUse }) => {
      const result = await update({
        data: {
          resumeVersionId,
          source: { markdown: input.markdown },
          ...versionUseFields(input.use, jobId),
        },
      })
      if (!result.ok) return result
      // Made matchable, its status, Compare versions and list scores change: refresh the app.
      await (input.use === "export"
        ? Promise.all(
            [
              resumeVersionQueryOptions(resumeVersionId).queryKey,
              resumePreviewQueryKey(resumeVersionId),
            ].map((queryKey) => client.invalidateQueries({ queryKey }))
          )
        : client.invalidateQueries({ queryKey: appQueryKey }))
      return result
    },
    onSuccess: (result) => {
      if (result.ok) onDone()
    },
  })
  const busy = mutation.isPending
  const error =
    validationError ||
    (mutation.data?.ok === false
      ? saveErrors[mutation.data.error]
      : mutation.isError
        ? "This version could not be saved. Please try again."
        : "")

  return (
    <form
      aria-label="Edit version"
      aria-busy={busy}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        if (!/\S/.test(draft)) {
          setValidationError("Enter the resume text for this version.")
          return
        }
        setValidationError("")
        mutation.mutate({ markdown: draft, use })
      }}
    >
      <Textarea
        aria-label="Resume Markdown"
        aria-describedby={error ? errorId : undefined}
        value={draft}
        disabled={busy}
        onChange={(event) => {
          setDraft(event.target.value)
          mutation.reset()
        }}
        className="min-h-0 flex-1 resize-none rounded-none border-0 px-4 py-3 font-mono text-xs leading-5 focus-visible:ring-0"
      />
      <div className="space-y-2 border-t p-3">
        <UseForSelect
          value={use}
          disabled={busy}
          onChange={(next) => {
            setUse(next)
            mutation.reset()
          }}
        />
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
            {use === "export"
              ? versionUseHint(use)
              : `${versionUseHint(use)} Its text is then fixed.`}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onDone}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Saving…" : use === "export" ? "Save" : "Save and match"}
          </Button>
        </div>
      </div>
    </form>
  )
}
