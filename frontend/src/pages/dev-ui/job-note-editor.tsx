import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import type { JobListEntry } from "@repo/backend/job-search/schema"
import { Button } from "#components/ui/button"
import { Field, FieldLabel } from "#components/ui/field"
import { Textarea } from "#components/ui/textarea"
import { setJobNote } from "#pages/app/api/job-actions.functions.ts"
import {
  jobActionMutationKey,
  jobEntriesQueryOptions,
  jobQueryOptions,
} from "#pages/dev-ui/api/jobs.queries.ts"

/** Saves one job's note explicitly; the draft stays editable and retryable after a failed write. */
export function JobNoteEditor({
  jobId,
  note,
  draft,
  onDraftChange,
}: {
  jobId: JobListEntry["job"]["id"]
  /** The saved note; null when none. */
  note: string | null
  draft: string | undefined
  onDraftChange: (draft: string | undefined) => void
}): React.JSX.Element {
  // An absent draft follows refetches; only actual local edits live at page scope.
  const text = draft ?? note ?? ""
  const queryClient = useQueryClient()
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  const queryKey = jobEntriesQueryOptions().queryKey
  const mutation = useMutation({
    mutationKey: jobActionMutationKey,
    mutationFn: (value: string) => setJobNote({ data: { jobId, note: value } }),
    retry: false,
    onSuccess: async (saved) => {
      queryClient.setQueryData(
        queryKey,
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.map((item) =>
                item.job.id === saved.jobId
                  ? { ...item, note: saved.note }
                  : item
              ),
            })),
          }
      )
      queryClient.setQueryData(
        jobQueryOptions(saved.jobId).queryKey,
        (job) => job && { ...job, note: saved.note }
      )
      onDraftChange(undefined)
      await queryClient.invalidateQueries({ queryKey })
    },
  })
  const dirty = (text.trim() ? text : null) !== note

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
            onDraftChange(next === (note ?? "") ? undefined : next)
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
