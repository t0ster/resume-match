import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import type { JobListEntry } from "@repo/backend/api/client"
import { Button } from "#components/ui/button"
import { Field, FieldLabel } from "#components/ui/field"
import { Textarea } from "#components/ui/textarea"
import { setJobNote } from "#pages/dev-ui/api/job-actions.functions.ts"
import {
  jobActionMutationKey,
  jobEntriesQueryOptions,
} from "#pages/dev-ui/api/handjob.queries.ts"

/** Saves one job's note explicitly; the draft stays editable and retryable after a failed write. */
export function JobNoteEditor({
  entry,
  draft,
  onDraftChange,
}: {
  entry: JobListEntry
  draft: string | undefined
  onDraftChange: (draft: string | undefined) => void
}): React.JSX.Element {
  // An absent draft follows refetches; only actual local edits live at page scope.
  const text = draft ?? entry.note ?? ""
  const queryClient = useQueryClient()
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  const queryKey = jobEntriesQueryOptions(entry.resumeId).queryKey
  const mutation = useMutation({
    mutationKey: jobActionMutationKey,
    mutationFn: (note: string) =>
      setJobNote({
        data: { resumeId: entry.resumeId, jobId: entry.job.id, note },
      }),
    retry: false,
    onSuccess: async (saved) => {
      queryClient.setQueryData(queryKey, (entries) =>
        entries?.map((item) =>
          item.job.id === saved.jobId ? { ...item, note: saved.note } : item
        )
      )
      onDraftChange(undefined)
      await queryClient.invalidateQueries({ queryKey })
    },
  })
  const dirty = (text.trim() ? text : null) !== entry.note

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        mutation.mutate(text)
      }}
    >
      <Field>
        <FieldLabel htmlFor="job-action-note">Note</FieldLabel>
        <Textarea
          id="job-action-note"
          value={text}
          maxLength={10_000}
          disabled={writing}
          onChange={(event) => {
            const next = event.target.value
            onDraftChange(next === (entry.note ?? "") ? undefined : next)
            mutation.reset()
          }}
        />
      </Field>
      <Button size="sm" type="submit" disabled={writing || !dirty}>
        {mutation.isPending
          ? "Saving note…"
          : mutation.isError
            ? "Retry save note"
            : "Save note"}
      </Button>
      <p role="status" className="text-xs text-muted-foreground">
        {dirty ? "Unsaved changes" : mutation.isSuccess ? "Saved" : ""}
      </p>
      {mutation.error && (
        <p role="alert" className="text-red-700 dark:text-red-300">
          Note not saved: {mutation.error.message}
        </p>
      )}
    </form>
  )
}
