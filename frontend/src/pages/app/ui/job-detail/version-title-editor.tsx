import { useEffect, useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { renameResumeVersionInputSchema } from "@repo/backend/profile/schema"
import { Schema } from "effect"
import { Pencil } from "lucide-react"
import { Button } from "#components/ui/button"
import { Input } from "#components/ui/input"
import { renameResumeVersion } from "#pages/app/api/app.functions.ts"
import { resumesQueryOptions } from "#pages/app/api/app.queries.ts"

/**
 * Inline version title editing: the title beside a rename button; Enter saves, Escape cancels.
 * Mount with the version ID as key to isolate drafts.
 */
export function VersionTitleEditor({
  resumeVersionId,
  title,
}: {
  resumeVersionId: string
  title: string
}) {
  const client = useQueryClient()
  const rename = useServerFn(renameResumeVersion)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(title)
  const [validationError, setValidationError] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const hydrated = useHydrated()
  useEffect(() => {
    if (editing) {
      titleInput.current?.focus()
      titleInput.current?.select()
    }
  }, [editing])
  const finishEditing = () => {
    setEditing(false)
    requestAnimationFrame(() => editButton.current?.focus())
  }
  const mutation = useMutation({
    mutationFn: async (newTitle: string) => {
      await rename({ data: { resumeVersionId, title: newTitle } })
      // Every version title surface reads the resumes query; jobs hold only version IDs.
      await client.invalidateQueries({ queryKey: resumesQueryOptions.queryKey })
    },
    onSuccess: finishEditing,
  })
  const errorId = `${resumeVersionId}-title-error`

  if (!editing) {
    return (
      <span className="flex min-w-0 items-center gap-1">
        <span className="truncate">{title}</span>
        <Button
          ref={editButton}
          variant="ghost"
          size="icon-xs"
          aria-label={`Rename version ${title}`}
          disabled={!hydrated}
          onClick={() => {
            setDraft(title)
            setValidationError(false)
            mutation.reset()
            setEditing(true)
          }}
        >
          <Pencil aria-hidden="true" />
        </Button>
      </span>
    )
  }

  return (
    <form
      className="flex min-w-0 flex-1 flex-col gap-1"
      aria-busy={mutation.isPending}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !mutation.isPending) finishEditing()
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
          onClick={finishEditing}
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
