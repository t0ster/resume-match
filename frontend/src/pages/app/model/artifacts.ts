/** Artifact kinds as the job detail shows them, editor drafts and their validation. */
import { Schema } from "effect"
import { FileText, Mic, Send, Inbox, StickyNote } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import {
  artifactContentSchema,
  artifactDay,
} from "@repo/backend/job-list/schema"
import type {
  ArtifactContent,
  ArtifactKind,
  MessageDirection,
} from "@repo/backend/job-list/schema"
import type { JobArtifact } from "./types"

/** Add-button and kind-select order. */
export const artifactKinds: ReadonlyArray<ArtifactKind> = [
  "note",
  "message",
  "transcript",
]

export const artifactKindLabels: Record<ArtifactKind, string> = {
  note: "Note",
  message: "Message",
  transcript: "Transcript",
}

export const directionLabels: Record<MessageDirection, string> = {
  sent: "Sent",
  received: "Received",
}

/** An artifact's label and icon: a message's by its direction. */
export function artifactBadge(
  artifact: Pick<ArtifactContent, "kind" | "direction">
): { label: string; icon: LucideIcon } {
  switch (artifact.kind) {
    case "note":
      return { label: "Note", icon: StickyNote }
    case "transcript":
      return { label: "Transcript", icon: Mic }
    case "message":
      return artifact.direction === "sent"
        ? { label: "Sent", icon: Send }
        : { label: "Received", icon: Inbox }
  }
}

/** Kind icons for the add buttons and the kind select. */
export const artifactKindIcons: Record<ArtifactKind, LucideIcon> = {
  note: StickyNote,
  message: FileText,
  transcript: Mic,
}

/** An editor's fields; a non-message keeps its last direction so switching kinds back restores it. */
export interface ArtifactDraft {
  kind: ArtifactKind
  direction: MessageDirection
  title: string
  body: string
  /** `YYYY-MM-DD`; null when unknown. */
  date: string | null
}

/** An open artifact editor: adding one (its ID chosen up front, so a retry repeats safely) or editing one. */
export type ArtifactEditor =
  | { mode: "create"; id: string; draft: ArtifactDraft }
  | { mode: "edit"; id: JobArtifact["id"]; draft: ArtifactDraft }

/** Today in the browser's time zone, `YYYY-MM-DD`. */
export function todayIso(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** A new artifact's draft, dated today. */
export function newDraft(
  kind: ArtifactKind,
  direction: MessageDirection = "sent"
): ArtifactDraft {
  return { kind, direction, title: "", body: "", date: todayIso() }
}

/** A stored artifact's draft, for editing. */
export function draftOf(artifact: JobArtifact): ArtifactDraft {
  return {
    kind: artifact.kind,
    direction: artifact.direction ?? "sent",
    title: artifact.title ?? "",
    body: artifact.body,
    date: artifact.date,
  }
}

/** The draft as stored content: a blank title is none; only messages have a direction. */
export function contentOf(draft: ArtifactDraft): ArtifactContent {
  const title = draft.title.trim() || null
  const fields = { title, body: draft.body, date: draft.date }
  return draft.kind === "message"
    ? { kind: "message", direction: draft.direction, ...fields }
    : { kind: draft.kind, direction: null, ...fields }
}

const [messageContentSchema] = artifactContentSchema.members
const titleMax = 200
export const bodyMax = 100_000

/** Why the draft cannot be saved; undefined when it can. Limits come from the owning schema. */
export function draftProblem(draft: ArtifactDraft): string | undefined {
  if (!draft.body.trim()) return "Write something first."
  if (!Schema.is(messageContentSchema.fields.title)(draft.title.trim() || null))
    return `Title must be at most ${titleMax} characters.`
  if (!Schema.is(messageContentSchema.fields.body)(draft.body))
    return `Text must be at most ${charCount.format(bodyMax)} characters.`
  if (!Schema.is(artifactContentSchema)(contentOf(draft)))
    return "This artifact cannot be saved."
  return undefined
}

export const charCount = new Intl.NumberFormat("en-US")

const dayFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
})
const dayYearFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
})
const monthFormat = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
})

/** A calendar day at local noon, so formatting never shifts it to a neighbouring day. */
export const localDay = (day: string): Date => new Date(`${day}T12:00:00`)

/** "Nov 20", with the year when it is not the current one (or `withYear`). */
export function dayLabel(day: string, withYear = false): string {
  const date = localDay(day)
  return (
    withYear || date.getFullYear() !== new Date().getFullYear()
      ? dayYearFormat
      : dayFormat
  ).format(date)
}

/** The month an artifact is grouped under, `YYYY-MM`, from the day it sorts by. */
export const artifactMonth = (artifact: JobArtifact): string =>
  artifactDay(artifact).slice(0, 7)

/** "November 2026". */
export const monthLabel = (month: string): string =>
  monthFormat.format(localDay(`${month}-01`))

/** A date picked in the calendar as `YYYY-MM-DD`. */
export function isoOfDay(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}
