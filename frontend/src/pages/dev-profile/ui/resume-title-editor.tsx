import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { renameResumeInputSchema } from "@repo/backend/profile/schema"
import { Schema } from "effect"
import { Pencil } from "lucide-react"
import { Button } from "#components/ui/button"
import { CardTitle } from "#components/ui/card"
import { FieldLabel } from "#components/ui/field"
import { Input } from "#components/ui/input"
import { resumesQueryOptions as appResumesQueryOptions } from "#pages/app/api/app.queries.ts"
import { renameResume } from "../api/profile.functions"
import { resumeQueryOptions, resumesQueryOptions } from "../api/profile.queries"

/** Inline resume title editing; mount with the resume ID as key to isolate drafts. */
export function ResumeTitleEditor({
  resumeId,
  title,
}: {
  resumeId: string
  title: string
}) {
  const client = useQueryClient()
  const rename = useServerFn(renameResume)
  return (
    <InlineTitleEditor
      noun="resume"
      title={title}
      rename={async (newTitle) => {
        await rename({ data: { resumeId, title: newTitle } })
        await Promise.all([
          client.invalidateQueries({
            queryKey: resumeQueryOptions(resumeId).queryKey,
          }),
          client.invalidateQueries({ queryKey: resumesQueryOptions.queryKey }),
          client.invalidateQueries({
            queryKey: appResumesQueryOptions.queryKey,
          }),
        ])
      }}
    >
      <CardTitle className="min-w-0 break-words normal-case">
        <h2>{title}</h2>
      </CardTitle>
    </InlineTitleEditor>
  )
}

/**
 * Inline title editing: `children` shows the title beside a rename button; the form validates
 * with the shared title schema, `rename` saves and refreshes. Enter saves, Escape cancels.
 */
export function InlineTitleEditor({
  noun,
  title,
  rename,
  children,
  disabled,
}: {
  noun: string
  title: string
  rename: (title: string) => Promise<unknown>
  children: ReactNode
  /** Disables renaming, e.g. before the server lists the item. */
  disabled?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(title)
  const [validationError, setValidationError] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const inputId = useId()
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
    mutationFn: rename,
    onSuccess: finishEditing,
  })

  if (!editing) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {children}
        <Button
          ref={editButton}
          variant="ghost"
          size="icon-sm"
          aria-label={`Rename ${noun} ${title}`}
          disabled={!hydrated || disabled}
          onClick={() => {
            setDraft(title)
            setValidationError(false)
            mutation.reset()
            setEditing(true)
          }}
        >
          <Pencil aria-hidden="true" />
        </Button>
      </div>
    )
  }

  return (
    <form
      className="min-w-0 flex-1 space-y-2"
      aria-busy={mutation.isPending}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !mutation.isPending) finishEditing()
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (mutation.isPending) return
        try {
          const newTitle = Schema.decodeUnknownSync(
            renameResumeInputSchema.fields.title
          )(draft)
          setValidationError(false)
          mutation.mutate(newTitle)
        } catch {
          setValidationError(true)
        }
      }}
    >
      <FieldLabel htmlFor={inputId}>
        {noun.charAt(0).toUpperCase() + noun.slice(1)} title
      </FieldLabel>
      <Input
        id={inputId}
        ref={titleInput}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        disabled={mutation.isPending}
        aria-invalid={validationError}
        aria-describedby={
          validationError || mutation.isError ? `${inputId}-error` : undefined
        }
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={mutation.isPending}>
          {mutation.isPending ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={mutation.isPending}
          onClick={finishEditing}
        >
          Cancel
        </Button>
      </div>
      {(validationError || mutation.isError) && (
        <p
          id={`${inputId}-error`}
          role="alert"
          className="text-sm text-red-700 dark:text-red-300"
        >
          {validationError
            ? `Enter a ${noun} title of 1–200 characters (excluding surrounding whitespace).`
            : `This ${noun} could not be renamed. Please try again.`}
        </p>
      )}
      <span role="status" className="sr-only">
        {mutation.isPending ? `Saving ${noun} title…` : ""}
      </span>
    </form>
  )
}
