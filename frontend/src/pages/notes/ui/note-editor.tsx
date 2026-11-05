import {
  RegistryContext,
  useAtomRefresh,
  useAtomValue,
} from "@effect/atom-react"
import { useNavigate } from "@tanstack/react-router"
import type * as DateTime from "effect/DateTime"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import { RotateCw, Trash2, X } from "lucide-react"
import { useContext, useEffect, useRef, useState } from "react"
import { noteTagSchema } from "@repo/backend/notes/schema"
import type { Note, NoteId, NoteTag } from "@repo/backend/notes/schema"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "#components/ui/alert-dialog"
import { Button } from "#components/ui/button"
import { Input } from "#components/ui/input"
import { Label } from "#components/ui/label"
import { Skeleton } from "#components/ui/skeleton"
import { Textarea } from "#components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group"
import {
  changeNoteAtom,
  dismissNoteFailure,
  noteDetailAtom,
  noteCreatingAtom,
  noteFailureAtom,
  noteSummaryAtom,
  submitNoteChange,
} from "#pages/notes/atoms.ts"
import type { NoteChange } from "#pages/notes/atoms.ts"
import { NoteCreated } from "#pages/notes/ui/note-row"
import { useDelayed } from "#pages/notes/ui/use-delayed.ts"

/** Multi-select toggle group over the tag catalog; each toggle applies or removes one tag. */
function NoteTagToggles({
  value,
  onToggle,
  disabled,
  blocked = disabled,
}: {
  value: ReadonlyArray<NoteTag>
  onToggle: (tag: NoteTag, present: boolean) => void
  disabled: boolean
  /** Ignores toggles without the disabled look (`disabled` adds it). */
  blocked?: boolean
}) {
  return (
    <ToggleGroup
      aria-label="Tags"
      aria-disabled={blocked || undefined}
      multiple
      variant="outline"
      size="sm"
      spacing={0}
      value={[...value]}
      disabled={disabled}
      onValueChange={(next: Array<string>) => {
        if (blocked) return
        const changed = noteTagSchema.literals.find(
          (tag) => next.includes(tag) !== value.includes(tag)
        )
        if (changed) onToggle(changed, next.includes(changed))
      }}
    >
      {noteTagSchema.literals.map((tag) => (
        <ToggleGroupItem key={tag} value={tag} className="capitalize">
          {tag}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** A failed change's message with Retry (the same change) and Dismiss. */
function FailureAlert({
  id,
  saving,
  onRetry,
  onDismiss,
}: {
  id: NoteId
  saving: boolean
  onRetry: (change: NoteChange) => void
  onDismiss?: () => void
}) {
  const registry = useContext(RegistryContext)
  const failure = useAtomValue(noteFailureAtom(id))
  if (!failure) return null
  return (
    <div
      role="alert"
      className="flex items-center gap-2 text-sm text-destructive"
    >
      {failure.message}
      <Button
        variant="outline"
        size="xs"
        disabled={saving}
        onClick={() => onRetry(failure.change)}
      >
        <RotateCw data-icon="inline-start" aria-hidden="true" />
        Retry
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Dismiss"
        disabled={saving}
        onClick={() => {
          dismissNoteFailure(registry, id)
          onDismiss?.()
        }}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}

/**
 * Title and body fields over a local draft, plus the creation date once known. A field without a
 * value yet (`null`) is a skeleton of the same shape, so the layout does not jump when it loads;
 * `placeholders: false` keeps that space but hides the skeleton.
 */
function NoteFields({
  title,
  body,
  createdAt,
  onTitle,
  onBody,
  disabled,
  readOnly = false,
  placeholders = true,
}: {
  title: string | null
  body: string | null
  createdAt?: DateTime.Utc | null
  onTitle: (title: string) => void
  onBody: (body: string) => void
  disabled: boolean
  /** Not editable without the disabled look (`disabled` adds it). */
  readOnly?: boolean
  placeholders?: boolean
}) {
  const skeleton = placeholders ? "animate-none" : "invisible animate-none"
  return (
    <>
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor="note-title">Title</Label>
          {createdAt === null ? (
            <Skeleton className={`h-4 w-24 ${skeleton}`} />
          ) : (
            createdAt && <NoteCreated at={createdAt} />
          )}
        </div>
        {title === null ? (
          <Skeleton className={`h-9 w-full ${skeleton}`} />
        ) : (
          <Input
            id="note-title"
            value={title}
            onChange={(event) => onTitle(event.target.value)}
            maxLength={200}
            autoComplete="off"
            disabled={disabled}
            readOnly={readOnly}
            aria-disabled={readOnly || undefined}
          />
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col space-y-1">
        <Label htmlFor="note-body">Body (Markdown)</Label>
        {body === null ? (
          <div className="min-h-48 flex-1 space-y-3 py-3">
            <Skeleton className={`h-3 w-4/5 ${skeleton}`} />
            <Skeleton className={`h-3 w-full ${skeleton}`} />
            <Skeleton className={`h-3 w-3/5 ${skeleton}`} />
            <Skeleton className={`h-3 w-2/3 ${skeleton}`} />
          </div>
        ) : (
          <Textarea
            id="note-body"
            value={body}
            onChange={(event) => onBody(event.target.value)}
            maxLength={20_000}
            disabled={disabled}
            readOnly={readOnly}
            aria-disabled={readOnly || undefined}
            className="min-h-48 flex-1 resize-none font-mono text-sm"
          />
        )}
      </div>
    </>
  )
}

/** A new note's change before its first Save, which generates its ID. */
const noChangeAtom = Atom.make(AsyncResult.initial<void, never>())

/** Calls `onSuccess` once the change submitted after `arm()` succeeds while mounted. */
function useOnSaved(id: NoteId | null, onSuccess: () => void) {
  const result = useAtomValue(id ? changeNoteAtom(id) : noChangeAtom)
  const armed = useRef(false)
  useEffect(() => {
    if (!armed.current || result.waiting) return
    armed.current = false
    if (AsyncResult.isSuccess(result)) onSuccess()
  })
  return {
    saving: result.waiting,
    arm: () => {
      armed.current = true
    },
  }
}

type NoteContent = Pick<Note, "title" | "body" | "tags">

/**
 * A creation not confirmed yet (pending or failed): its content read-only, with Retry (the exact
 * original Create, repeat-safe) and Dismiss when it failed. Editable once confirmed.
 */
function UnconfirmedCreation({
  id,
  content,
  onRetry,
}: {
  id: NoteId
  content: NoteContent
  onRetry: (change: NoteChange) => void
}) {
  const navigate = useNavigate()
  const saving = useAtomValue(changeNoteAtom(id)).waiting
  // Blocked at once; a pending creation looks disabled only after the shared delay, a failed one
  // (a lasting state) right away.
  const failed = useAtomValue(noteFailureAtom(id)) !== undefined
  const look = useDelayed(!failed) || failed
  return (
    <div aria-label="Unsaved note" className="flex h-full flex-col gap-3">
      <NoteFields
        title={content.title}
        body={content.body}
        onTitle={ignore}
        onBody={ignore}
        disabled={look}
        readOnly
      />
      <NoteTagToggles
        value={content.tags}
        onToggle={ignore}
        disabled={look}
        blocked
      />
      <FailureAlert
        id={id}
        saving={saving}
        onRetry={onRetry}
        onDismiss={() => void navigate({ to: "/notes", search: {} })}
      />
    </div>
  )
}

/**
 * An empty editor; its ID is generated on the first Save (create with the chosen tags). From then
 * until the creation is confirmed, the content is read-only; a confirmed creation replaces the URL.
 */
function NewNoteEditor() {
  const registry = useContext(RegistryContext)
  const navigate = useNavigate()
  const [id, setId] = useState<NoteId | null>(null)
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [tags, setTags] = useState<ReadonlyArray<NoteTag>>([])
  const { arm } = useOnSaved(id, () => {
    if (id) void navigate({ to: "/notes", search: { note: id }, replace: true })
  })
  const submit = (noteId: NoteId, change: NoteChange) => {
    arm()
    submitNoteChange(registry, noteId, change)
  }
  if (id)
    return (
      <UnconfirmedCreation
        id={id}
        content={{ title: title.trim(), body, tags }}
        onRetry={(change) => submit(id, change)}
      />
    )
  return (
    <form
      aria-label="New note"
      className="flex h-full flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        const noteId = crypto.randomUUID() as NoteId
        setId(noteId)
        submit(noteId, { _tag: "Create", title: title.trim(), body, tags })
      }}
    >
      <NoteFields
        title={title}
        body={body}
        onTitle={setTitle}
        onBody={setBody}
        disabled={false}
      />
      <NoteTagToggles
        value={tags}
        disabled={false}
        onToggle={(tag, present) =>
          setTags(
            noteTagSchema.literals.filter((t) =>
              t === tag ? present : tags.includes(t)
            )
          )
        }
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={!title.trim()}>
          Save
        </Button>
      </div>
    </form>
  )
}

/** A note's unsaved title and body, and the confirmed note version they were taken from. */
interface Draft {
  readonly base: Note
  readonly title: string
  readonly body: string
}

const draftOf = (note: Note): Draft => ({
  base: note,
  title: note.title,
  body: note.body,
})

/**
 * The draft after `note` loads: on a newly confirmed version, a pristine draft (or one the note
 * caught up with) follows it, e.g. a retried change confirmed after reopening; an edited draft is
 * kept. Optimistic values keep the version, so a pending or rolled-back change never moves it.
 */
const followNote = (draft: Draft | undefined, note: Note): Draft => {
  if (!draft) return draftOf(note)
  if (draft.base.version === note.version) return draft
  const pristine =
    (draft.title === draft.base.title && draft.body === draft.base.body) ||
    (draft.title === note.title && draft.body === note.body)
  return pristine ? draftOf(note) : { ...draft, base: note }
}

/**
 * A loaded note's editor: draft title/body with Save, tag toggles at once, Delete with confirm.
 * While the note's own change saves, Save, tags and Delete are blocked at once (`aria-disabled`,
 * clicks ignored) but look disabled only after 300 ms, so fast saves change nothing visibly.
 */
function NoteForm({
  note,
  draft,
  onDraft,
  saving,
  change,
}: {
  note: Note
  draft: Draft
  onDraft: (update: (draft: Draft) => Draft) => void
  saving: boolean
  change: (next: NoteChange) => void
}) {
  const { title, body } = draft
  const setTitle = (next: string) => onDraft((d) => ({ ...d, title: next }))
  const setBody = (next: string) => onDraft((d) => ({ ...d, body: next }))
  const dirty = title.trim() !== note.title || body !== note.body
  const savingLook = useDelayed(saving)
  const [confirming, setConfirming] = useState(false)
  return (
    <form
      aria-label="Edit note"
      className="flex h-full flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) change({ _tag: "Update", title: title.trim(), body })
      }}
    >
      <NoteFields
        title={title}
        body={body}
        createdAt={note.createdAt}
        onTitle={setTitle}
        onBody={setBody}
        // Stay editable (and undimmed) while a change saves: typing then is a dirty draft, which
        // the confirmation keeps. Save, tags and Delete stay blocked.
        disabled={false}
      />
      <NoteTagToggles
        value={note.tags}
        disabled={savingLook}
        blocked={saving}
        onToggle={(tag, present) => change({ _tag: "SetTag", tag, present })}
      />
      <FailureAlert id={note.id} saving={saving} onRetry={change} />
      <div className="flex justify-between gap-2">
        <Button
          type="submit"
          aria-disabled={saving || undefined}
          disabled={savingLook || !dirty || !title.trim()}
        >
          Save
        </Button>
        <AlertDialog
          open={confirming}
          onOpenChange={(open) => setConfirming(open && !saving)}
        >
          <AlertDialogTrigger
            render={
              <Button
                type="button"
                variant="outline"
                aria-disabled={saving || undefined}
                disabled={savingLook}
              >
                <Trash2 data-icon="inline-start" aria-hidden="true" />
                Delete
              </Button>
            }
          />
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{note.title}”?</AlertDialogTitle>
              <AlertDialogDescription>
                This can't be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => change({ _tag: "Delete" })}
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </form>
  )
}

const ignore = () => {}

/**
 * While the full note loads: what the list knows (title, tags, created date) in the final layout,
 * every control disabled, and unknown fields reserved; their static skeletons appear only after
 * 300 ms of loading, so fast reads never flash them. Each loading period (a new selection or a
 * reread) mounts this anew and starts its own delay.
 */
function NoteLoading({ id }: { id: NoteId }) {
  const summary = useAtomValue(noteSummaryAtom(id))
  // Blocked at once; the disabled look and skeletons appear together after the shared delay.
  const delayed = useDelayed(true)
  return (
    <div aria-busy="true" className="flex h-full flex-col gap-3">
      <NoteFields
        title={summary?.title ?? null}
        body={null}
        createdAt={summary?.createdAt ?? null}
        onTitle={ignore}
        onBody={ignore}
        disabled={delayed}
        readOnly
        placeholders={delayed}
      />
      {summary ? (
        <NoteTagToggles
          value={summary.tags}
          onToggle={ignore}
          disabled={delayed}
          blocked
        />
      ) : (
        <Skeleton
          className={`h-9 w-80 animate-none ${delayed ? "" : "invisible"}`}
        />
      )}
      <div className="flex justify-between gap-2">
        {/* Looks as it will once the note arrives: an unedited note has nothing to save. */}
        <Button disabled>Save</Button>
        <Button variant="outline" aria-disabled disabled={delayed}>
          <Trash2 data-icon="inline-start" aria-hidden="true" />
          Delete
        </Button>
      </div>
    </div>
  )
}

/**
 * Owns the note's changes, so a confirmed deletion clears `?note` even after the form unmounts,
 * and its draft, so a reread (loading state) keeps unsaved edits; a new selection starts afresh.
 */
function ExistingNoteEditor({ id }: { id: NoteId }) {
  const registry = useContext(RegistryContext)
  const navigate = useNavigate()
  const detail = useAtomValue(noteDetailAtom(id))
  const creating = useAtomValue(noteCreatingAtom(id))
  const [stored, setDraft] = useState<Draft>()
  const loaded =
    AsyncResult.isSuccess(detail) && typeof detail.value === "object"
      ? detail.value
      : undefined
  const draft = loaded && followNote(stored, loaded)
  if (draft && draft !== stored) setDraft(draft)
  const retry = useAtomRefresh(noteDetailAtom(id))
  const failure = useAtomValue(noteFailureAtom(id))
  const deleting = useRef(false)
  const { saving, arm } = useOnSaved(id, () => {
    if (deleting.current) void navigate({ to: "/notes", search: {} })
  })
  const change = (next: NoteChange) => {
    deleting.current = next._tag === "Delete"
    arm()
    submitNoteChange(registry, id, next)
  }
  if (creating) {
    const content = failure?.change._tag === "Create" ? failure.change : loaded
    return content ? (
      <UnconfirmedCreation id={id} content={content} onRetry={change} />
    ) : (
      <NoteLoading id={id} />
    )
  }
  if (AsyncResult.isFailure(detail))
    return (
      <div role="alert" className="space-y-2">
        <p>The note could not be loaded.</p>
        <Button onClick={retry} disabled={detail.waiting}>
          Retry
        </Button>
      </div>
    )
  if (!AsyncResult.isSuccess(detail)) return <NoteLoading id={id} />
  const value = detail.value
  if (value === "not-found")
    return <p className="text-muted-foreground">Note not found</p>
  if (value === "deleted")
    return (
      <div className="space-y-2">
        <p className="text-muted-foreground">
          {saving ? "Deleting…" : "Note deleted"}
        </p>
        <FailureAlert id={id} saving={saving} onRetry={change} />
      </div>
    )
  return (
    <NoteForm
      note={value}
      draft={draft ?? draftOf(value)}
      onDraft={(update) => setDraft((d) => update(d ?? draftOf(value)))}
      saving={saving}
      change={change}
    />
  )
}

/**
 * The selected note's editor: title input, Markdown body textarea, Save (enabled when the draft
 * differs and nothing is saving), catalog tag toggles and Delete (confirm dialog). Title and body
 * are a local draft, reset when the selection changes, sent by Save. Tag toggles apply or remove a
 * tag at once (optimistic), like job labels. Failures show the generic message with Retry.
 * `note: "new"` starts empty and its tag toggles are part of the draft; its ID is generated on the
 * first Save (create with the chosen tags) and kept for retries. A missing note shows "Note not found".
 */
export function NoteEditor({ note }: { note: NoteId | "new" }) {
  return note === "new" ? (
    <NewNoteEditor key="new" />
  ) : (
    <ExistingNoteEditor key={note} id={note} />
  )
}
