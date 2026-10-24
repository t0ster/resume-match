import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { setJobNoteInputSchema } from "@repo/backend/api/client"
import { setJobNote } from "#lib/job-actions.functions"
import { Button } from "#components/ui/button"
import { Textarea } from "#components/ui/textarea"
import {
  jobActionMutationKey,
  jobDetailQueryOptions,
} from "../../api/app.queries"
import type { JobDetail, JobListItem } from "../../model/types"

/** Explicit note save; the local draft is discarded when this job's pane unmounts. */
export function JobNoteEditor({
  resumeId,
  jobId,
  note,
  disabled,
}: {
  resumeId: string
  jobId: JobListItem["id"]
  note: JobDetail["note"]
  disabled: boolean
}): React.JSX.Element {
  const [draft, setDraft] = useState<string>()
  const text = draft ?? note ?? ""
  const client = useQueryClient()
  const queryKey = jobDetailQueryOptions(resumeId, jobId).queryKey
  const mutation = useMutation({
    mutationKey: jobActionMutationKey(resumeId),
    mutationFn: (value: string) =>
      setJobNote({ data: { resumeId, jobId, note: value } }),
    retry: false,
    onSuccess: async (saved, submitted) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, (detail) =>
        detail ? { ...detail, note: saved.note } : detail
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
  const valid = setJobNoteInputSchema.shape.note.safeParse(text).success
  const save = () => {
    if (
      !disabled &&
      client.isMutating({ mutationKey: jobActionMutationKey(resumeId) }) ===
        0 &&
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
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            save()
          }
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
