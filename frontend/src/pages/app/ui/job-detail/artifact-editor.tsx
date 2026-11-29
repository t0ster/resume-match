import { CalendarDays, X } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { Calendar } from "#components/ui/calendar"
import { Input } from "#components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "#components/ui/popover"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { Textarea } from "#components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group"
import type { ArtifactKind } from "@repo/backend/job-list/schema"
import {
  artifactKindIcons,
  artifactKindLabels,
  artifactKinds,
  bodyMax,
  charCount,
  dayLabel,
  directionLabels,
  draftProblem,
  isoOfDay,
  localDay,
} from "../../model/artifacts"
import type { ArtifactDraft } from "../../model/artifacts"

const titlePlaceholders: Record<ArtifactKind, string> = {
  note: "Title (optional)",
  message: "Title (optional), e.g. Cover letter",
  transcript: "Title (optional), e.g. Tech interview",
}

const bodyPlaceholders: Record<ArtifactKind, string> = {
  note: "Private Markdown: questions to ask, contacts, impressions…",
  message: "The message as sent or received, in Markdown",
  transcript: "The conversation, both sides, in Markdown",
}

/**
 * Inline add and edit form: kind (a message also its direction), date, title and Markdown body.
 * The parent owns the draft, so it survives the side panel remounting. ⌘/Ctrl+Enter saves,
 * Escape cancels.
 */
export function ArtifactEditor({
  draft,
  onDraftChange,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  draft: ArtifactDraft
  onDraftChange: (draft: ArtifactDraft) => void
  submitLabel: string
  pending: boolean
  /** Shown when the last save failed; the draft stays for a retry. */
  error: string | undefined
  onSubmit: () => void
  onCancel: () => void
}) {
  const problem = draftProblem(draft)
  // Fields lock while saving, so nothing typed meanwhile is lost when the save closes the editor.
  const set = (fields: Partial<ArtifactDraft>) => {
    if (!pending) onDraftChange({ ...draft, ...fields })
  }
  const submit = () => {
    if (!problem && !pending) onSubmit()
  }
  return (
    <form
      aria-label={`${submitLabel} artifact`}
      className="space-y-2 rounded-2xl border bg-muted/30 p-3"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation()
          onCancel()
        } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          submit()
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <KindSelect
          value={draft.kind}
          disabled={pending}
          onChange={(kind) => set({ kind })}
        />
        {draft.kind === "message" && (
          <ToggleGroup
            variant="outline"
            size="sm"
            spacing={0}
            aria-label="Direction"
            disabled={pending}
            value={[draft.direction]}
            onValueChange={(value: string[]) => {
              const direction = value[0]
              if (direction === "sent" || direction === "received")
                set({ direction })
            }}
          >
            {(["sent", "received"] as const).map((direction) => (
              <ToggleGroupItem key={direction} value={direction}>
                {directionLabels[direction]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <DateField
          value={draft.date}
          disabled={pending}
          onChange={(date) => set({ date })}
        />
      </div>
      <Input
        aria-label="Title"
        disabled={pending}
        placeholder={titlePlaceholders[draft.kind]}
        value={draft.title}
        onChange={(event) => set({ title: event.target.value })}
      />
      <Textarea
        aria-label="Text"
        autoFocus
        disabled={pending}
        rows={6}
        placeholder={bodyPlaceholders[draft.kind]}
        className="max-h-[50vh] overflow-y-auto bg-background"
        value={draft.body}
        onChange={(event) => set({ body: event.target.value })}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" type="submit" disabled={!!problem || pending}>
          {pending ? "Saving…" : error ? "Retry" : submitLabel}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onCancel}>
          Cancel
        </Button>
        <span
          className={cn(
            "ml-auto text-xs text-muted-foreground tabular-nums",
            draft.body.length > bodyMax && "text-red-700"
          )}
        >
          {charCount.format(draft.body.length)} / {charCount.format(bodyMax)}
        </span>
      </div>
      {draft.body.trim() && problem && (
        <p role="status" className="text-xs text-red-700">
          {problem}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </form>
  )
}

function KindSelect({
  value,
  disabled,
  onChange,
}: {
  value: ArtifactKind
  disabled: boolean
  onChange: (kind: ArtifactKind) => void
}) {
  const Icon = artifactKindIcons[value]
  return (
    <Select
      items={artifactKinds.map((kind) => ({
        value: kind,
        label: artifactKindLabels[kind],
      }))}
      value={value}
      disabled={disabled}
      onValueChange={(next) => next !== null && onChange(next)}
    >
      <SelectTrigger size="sm" aria-label="Kind">
        <Icon aria-hidden="true" className="text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {artifactKinds.map((kind) => {
            const KindIcon = artifactKindIcons[kind]
            return (
              <SelectItem key={kind} value={kind}>
                <KindIcon aria-hidden="true" />
                {artifactKindLabels[kind]}
              </SelectItem>
            )
          })}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/** Optional day: a button opening a calendar, and a clear button once set. */
function DateField({
  value,
  disabled,
  onChange,
}: {
  value: string | null
  disabled: boolean
  onChange: (date: string | null) => void
}) {
  return (
    <span className="inline-flex items-center">
      <Popover>
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              aria-label={value ? `Date: ${dayLabel(value, true)}` : "Add date"}
              className={cn(!value && "text-muted-foreground")}
            >
              <CalendarDays aria-hidden="true" />
              {value ? dayLabel(value, true) : "Add date"}
            </Button>
          }
        />
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            selected={value ? localDay(value) : undefined}
            defaultMonth={value ? localDay(value) : undefined}
            onSelect={(day) => onChange(day ? isoOfDay(day) : null)}
          />
        </PopoverContent>
      </Popover>
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={disabled}
          aria-label="Clear date"
          onClick={() => onChange(null)}
        >
          <X />
        </Button>
      )}
    </span>
  )
}
