import { useEffect, useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useServerFn } from "@tanstack/react-start"
import { renameResumeVersionInputSchema } from "@repo/backend/profile/schema"
import { Schema } from "effect"
import { Button } from "#components/ui/button"
import { Input } from "#components/ui/input"
import { renameResumeVersion } from "#pages/app/api/app.functions.ts"
import { resumesQueryOptions } from "#pages/app/api/app.queries.ts"

/**
 * Inline version title form, prefilled and focused on mount; Enter saves, Escape cancels. Mount
 * while renaming, keyed by version ID to isolate drafts.
 */
export function VersionTitleEditor({
  resumeVersionId,
  title,
  onDone,
}: {
  resumeVersionId: string
  title: string
  /** Called on cancel or once the new title is saved. */
  onDone: () => void
}) {
  const client = useQueryClient()
  const rename = useServerFn(renameResumeVersion)
  const [draft, setDraft] = useState(title)
  const [validationError, setValidationError] = useState(false)
  const titleInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    titleInput.current?.focus()
    titleInput.current?.select()
  }, [])
  const mutation = useMutation({
    mutationFn: async (newTitle: string) => {
      await rename({ data: { resumeVersionId, title: newTitle } })
      // Every version title surface reads the resumes query; jobs hold only version IDs.
      await client.invalidateQueries({ queryKey: resumesQueryOptions.queryKey })
    },
    onSuccess: onDone,
  })
  const errorId = `${resumeVersionId}-title-error`

  return (
    <form
      className="flex min-w-0 flex-1 flex-col gap-1"
      aria-busy={mutation.isPending}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !mutation.isPending) onDone()
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (mutation.isPending) return
        try {
          const newTitle = Schema.decodeUnknownSync(
            renameResumeVersionInputSchema.fields.title
          )(draft)
          setValidationError(false)
          mutation.mutate(newTitle)
        } catch {
          setValidationError(true)
        }
      }}
    >
      <div className="flex items-center gap-1">
        <Input
          ref={titleInput}
          aria-label="Version title"
          className="h-7 min-w-0 flex-1"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={mutation.isPending}
          aria-invalid={validationError}
          aria-describedby={
            validationError || mutation.isError ? errorId : undefined
          }
        />
        <Button type="submit" size="xs" disabled={mutation.isPending}>
          {mutation.isPending ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={mutation.isPending}
          onClick={onDone}
        >
          Cancel
        </Button>
      </div>
      {(validationError || mutation.isError) && (
        <p
          id={errorId}
          role="alert"
          className="text-xs font-normal text-red-700 dark:text-red-300"
        >
          {validationError
            ? "Enter a version title of 1–200 characters (excluding surrounding whitespace)."
            : "This version could not be renamed. Please try again."}
        </p>
      )}
      <span role="status" className="sr-only">
        {mutation.isPending ? "Saving version title…" : ""}
      </span>
    </form>
  )
}
