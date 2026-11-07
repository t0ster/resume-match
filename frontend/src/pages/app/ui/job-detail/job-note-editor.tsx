import { Schema } from "effect"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { setJobNoteInputSchema } from "@repo/backend/job-list/schema"
import { setJobNote } from "#pages/app/api/job-actions.functions.ts"
import { Button } from "#components/ui/button"
import { Textarea } from "#components/ui/textarea"
import type { getJobDetail } from "../../api/app.functions"
import { jobActionMutationKey, jobQueryKey } from "../../api/app.queries"
import type { JobDetailFacts, JobListItem } from "../../model/types"

/**
 * Explicit note save; the note belongs to the job, whichever resume is inspected. The pane owns
 * the draft, so it survives this editor remounting when the side panel docks or stacks, and is
 * discarded when this job's pane unmounts.
 */
export function JobNoteEditor({
  jobId,
  note,
  disabled,
  draft,
  setDraft,
}: {
  jobId: JobListItem["id"]
  note: JobDetailFacts["note"]
  disabled: boolean
  /** Undefined while the saved note is shown unchanged. */
  draft: string | undefined
  setDraft: React.Dispatch<React.SetStateAction<string | undefined>>
}): React.JSX.Element {
  const text = draft ?? note ?? ""
  const client = useQueryClient()
  // The job's read, shared by every inspected version.
  const queryKey = [...jobQueryKey, jobId]
  const mutation = useMutation({
    mutationKey: jobActionMutationKey,
    mutationFn: (value: string) => setJobNote({ data: { jobId, note: value } }),
    retry: false,
    onSuccess: async (saved, submitted) => {
      await client.cancelQueries({ queryKey })
      client.setQueriesData<Awaited<ReturnType<typeof getJobDetail>>>(
        { queryKey },
        (read) =>
          read && { ...read, detail: { ...read.detail, note: saved.note } }
      )
      setDraft((current) => (current === submitted ? undefined : current))
      await client.invalidateQueries({ queryKey })
    },
    onError: () => {
      toast.error(
        "Could not confirm note save. Reopen the job to check saved state.",
        { duration: Infinity }
      )
      void client.invalidateQueries({ queryKey })
    },
  })
  const dirty = (text.trim() ? text : null) !== note
  // Use the owning schema: native maxLength counts UTF-16 units, not the API's characters.
  const valid = Schema.is(setJobNoteInputSchema.fields.note)(text)
  const save = () => {
    if (
      !disabled &&
      client.isMutating({ mutationKey: jobActionMutationKey }) === 0 &&
      dirty &&
      valid
    )
      mutation.mutate(text)
  }
  return (
    <section aria-labelledby="note-heading" className="space-y-2">
      <label
        id="note-heading"
        htmlFor="job-note"
        className="text-sm font-semibold"
      >
        Note
      </label>
      <Textarea
        id="job-note"
        value={text}
        rows={3}
        placeholder="Recruiter contacts, interview dates, questions to ask…"
        disabled={mutation.isPending}
        onChange={(event) => {
          setDraft(event.target.value)
          mutation.reset()
        }}
      />
      <div className="flex items-center gap-3">
        <Button
          size="sm"
          onClick={save}
          disabled={disabled || mutation.isPending || !dirty || !valid}
        >
          {mutation.isPending
            ? "Saving note…"
            : mutation.isError
              ? "Retry save"
              : "Save note"}
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {!valid
            ? "Note must be at most 10,000 characters."
            : dirty
              ? "Unsaved changes"
              : mutation.isSuccess
                ? "Saved"
                : ""}
        </span>
      </div>
      {mutation.isError && (
        <p role="alert" className="text-sm text-red-700">
          Could not confirm note save. Your draft is still here; retry or
          refresh to check saved state.
        </p>
      )}
    </section>
  )
}
