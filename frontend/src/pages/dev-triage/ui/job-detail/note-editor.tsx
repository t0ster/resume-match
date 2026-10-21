import { useState } from "react"
import { Separator } from "#components/ui/separator"
import { Textarea } from "#components/ui/textarea"

/** Private note on the triage; saves on blur or ⌘/Ctrl+Enter. */
export function NoteEditor({
  note,
  onSave,
}: {
  note: string | null
  onSave: (note: string) => void
}) {
  const [draft, setDraft] = useState(note ?? "")
  const [savedAt, setSavedAt] = useState<Date>()
  const dirty = draft !== (note ?? "")

  const save = () => {
    if (!dirty) return
    onSave(draft)
    setSavedAt(new Date())
  }

  return (
    <section aria-labelledby="note-heading" className="space-y-2">
      <div className="flex items-baseline justify-between">
        <label
          id="note-heading"
          htmlFor="triage-note"
          className="text-sm font-semibold"
        >
          Notes
        </label>
        <span aria-live="polite" className="text-xs text-muted-foreground">
          {dirty ? "Unsaved changes" : savedAt ? "Saved" : ""}
        </span>
      </div>
      <Textarea
        id="triage-note"
        value={draft}
        placeholder="Recruiter contacts, interview dates, questions to ask…"
        rows={3}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save()
        }}
      />
      <Separator className="mt-6" />
    </section>
  )
}
