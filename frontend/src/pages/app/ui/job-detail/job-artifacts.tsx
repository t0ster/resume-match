import { useState } from "react"
import {
  ChevronDown,
  ChevronUp,
  Paperclip,
  PenLine,
  Plus,
  Trash2,
} from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { CopyButton } from "#components/ui/copy-button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import { MarkdownContent } from "#components/ui/markdown-content"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import type { ArtifactKind } from "@repo/backend/job-list/schema"
import {
  artifactBadge,
  artifactKindLabels,
  artifactKinds,
  artifactMonth,
  contentOf,
  dayLabel,
  draftOf,
  monthLabel,
  newDraft,
} from "../../model/artifacts"
import type { ArtifactEditor as EditorState } from "../../model/artifacts"
import type { JobArtifact } from "../../model/types"
import { useArtifactActions } from "../../state/use-artifact-actions"
import { IconAction } from "../shared/icon-action"
import { ArtifactEditor } from "./artifact-editor"

/** Bodies longer than this, or with more lines, start collapsed. */
const clampChars = 600
const clampLines = 10

/**
 * The open job's artifacts as one timeline, newest first, under month headings: sent messages on
 * the right and received ones on the left, as chat bubbles; notes and transcripts as full-width
 * cards. Adding and editing are inline; deleting is immediate, with Undo. The parent owns the open
 * editor, so a draft survives the side panel remounting.
 */
export function JobArtifacts({
  jobId,
  artifacts,
  editor,
  onEditorChange,
}: {
  jobId: string
  artifacts: ReadonlyArray<JobArtifact>
  editor: EditorState | undefined
  onEditorChange: (editor: EditorState | undefined) => void
}) {
  const actions = useArtifactActions(jobId)
  const saving = editor?.mode === "edit" ? actions.update : actions.create
  const open = (next: EditorState) => {
    actions.create.reset()
    actions.update.reset()
    onEditorChange(next)
  }
  const save = () => {
    if (!editor) return
    const input = { content: contentOf(editor.draft) }
    const done = { onSuccess: () => onEditorChange(undefined) }
    if (editor.mode === "create")
      actions.create.mutate({ id: editor.id, ...input }, done)
    else actions.update.mutate({ id: editor.id, ...input }, done)
  }
  const form = (submitLabel: string) =>
    editor && (
      <ArtifactEditor
        draft={editor.draft}
        onDraftChange={(draft) => onEditorChange({ ...editor, draft })}
        submitLabel={submitLabel}
        pending={saving.isPending}
        error={
          saving.isError
            ? "Could not confirm the save. Your text is still here; retry."
            : undefined
        }
        onSubmit={save}
        onCancel={() => onEditorChange(undefined)}
      />
    )
  // An edited artifact that is gone (deleted elsewhere) leaves its editor open at the top.
  const editedMissing =
    editor?.mode === "edit" && !artifacts.some(({ id }) => id === editor.id)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="toolbar"
        aria-label="Add artifact"
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-4 py-2"
      >
        {artifactKinds.map((kind) => (
          <AddButton
            key={kind}
            kind={kind}
            active={editor?.mode === "create" && editor.draft.kind === kind}
            onClick={() =>
              open({
                mode: "create",
                id: crypto.randomUUID(),
                draft: newDraft(kind),
              })
            }
          />
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        {editor && (editor.mode === "create" || editedMissing) && (
          <div className="mb-6">
            {form(editor.mode === "create" ? "Add" : "Save")}
          </div>
        )}
        {artifacts.length === 0 ? (
          editor?.mode !== "create" && (
            <Empty className="py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Paperclip />
                </EmptyMedia>
                <EmptyTitle>No artifacts yet</EmptyTitle>
                <EmptyDescription>
                  Keep the cover letter you sent, recruiter replies, interview
                  transcripts and private notes here, in the order they
                  happened.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        ) : (
          <ol aria-label="Artifacts" className="space-y-4">
            {artifacts.map((artifact, index) => {
              const month = artifactMonth(artifact)
              return (
                <li key={artifact.id}>
                  {(index === 0 ||
                    artifactMonth(artifacts[index - 1]) !== month) && (
                    <MonthHeading month={month} />
                  )}
                  {editor?.mode === "edit" && editor.id === artifact.id ? (
                    form("Save")
                  ) : (
                    <ArtifactItem
                      artifact={artifact}
                      onEdit={() =>
                        open({
                          mode: "edit",
                          id: artifact.id,
                          draft: draftOf(artifact),
                        })
                      }
                      onDelete={() => actions.remove(artifact)}
                    />
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </div>
  )
}

function AddButton({
  kind,
  active,
  onClick,
}: {
  kind: ArtifactKind
  active: boolean
  onClick: () => void
}) {
  return (
    <Button
      variant={active ? "secondary" : "outline"}
      size="xs"
      aria-label={`Add ${artifactKindLabels[kind].toLowerCase()}`}
      aria-pressed={active}
      onClick={onClick}
    >
      <Plus aria-hidden="true" />
      {artifactKindLabels[kind]}
    </Button>
  )
}

/** A dated line opening each month. */
function MonthHeading({ month }: { month: string }) {
  return (
    <div className="mb-3 flex items-center gap-3 text-xs font-medium text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      <time dateTime={month}>{monthLabel(month)}</time>
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}

/** A message as a chat bubble on its side, or a note or transcript as a card. */
function ArtifactItem({
  artifact,
  onEdit,
  onDelete,
}: {
  artifact: JobArtifact
  onEdit: () => void
  onDelete: () => void
}) {
  const badge = artifactBadge(artifact)
  const Icon = badge.icon
  const sent = artifact.kind === "message" && artifact.direction === "sent"
  const meta = (
    <div
      className={cn(
        "flex items-center gap-2 text-xs text-muted-foreground",
        sent && "flex-row-reverse"
      )}
    >
      <span className="inline-flex items-center gap-1 font-medium text-foreground/80">
        <Icon aria-hidden="true" className="size-3.5" />
        {badge.label}
      </span>
      {artifact.date ? (
        <time dateTime={artifact.date}>{dayLabel(artifact.date)}</time>
      ) : (
        <span className="italic">No date</span>
      )}
      <span
        className={cn(
          "flex items-center opacity-0 transition-opacity group-focus-within/artifact:opacity-100 group-hover/artifact:opacity-100",
          sent ? "mr-auto" : "ml-auto"
        )}
      >
        <IconAction label="Edit" onClick={onEdit}>
          <PenLine aria-hidden="true" />
        </IconAction>
        <IconAction label="Delete" onClick={onDelete}>
          <Trash2 aria-hidden="true" />
        </IconAction>
        <Tooltip>
          <TooltipTrigger render={<span className="inline-flex" />}>
            <CopyButton value={artifact.body} label="Copy text" />
          </TooltipTrigger>
          <TooltipContent>Copy text</TooltipContent>
        </Tooltip>
      </span>
    </div>
  )
  const content = (
    <>
      {artifact.title && (
        <h4 className="mb-1 text-sm font-semibold break-words">
          {artifact.title}
        </h4>
      )}
      <CollapsibleBody body={artifact.body} />
    </>
  )
  if (artifact.kind === "message")
    return (
      <article
        aria-label={`${badge.label} message${artifact.title ? `: ${artifact.title}` : ""}`}
        className={cn(
          "group/artifact flex max-w-[88%] flex-col gap-1",
          sent ? "ml-auto" : "mr-auto"
        )}
      >
        {meta}
        <div
          className={cn(
            "rounded-2xl px-3.5 py-2.5",
            sent
              ? "rounded-tr-md bg-sky-100 dark:bg-sky-950"
              : "rounded-tl-md bg-muted"
          )}
        >
          {content}
        </div>
      </article>
    )
  return (
    <article
      aria-label={`${badge.label}${artifact.title ? `: ${artifact.title}` : ""}`}
      className={cn(
        "group/artifact flex flex-col gap-1 rounded-xl border px-3.5 py-2.5",
        artifact.kind === "note"
          ? "border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/40"
          : "bg-card"
      )}
    >
      {meta}
      {content}
    </article>
  )
}

/** The Markdown body; a long one starts clamped with a "Show all" toggle. */
function CollapsibleBody({ body }: { body: string }) {
  const [expanded, setExpanded] = useState(false)
  const long = body.length > clampChars || body.split("\n").length > clampLines
  return (
    <>
      <div
        className={cn(
          long &&
            !expanded &&
            "max-h-40 overflow-hidden [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
        )}
      >
        <MarkdownContent
          markdown={body}
          className="markdown-compact text-sm leading-6 break-words"
        />
      </div>
      {long && (
        <Button
          variant="link"
          size="xs"
          className="self-start px-0"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? (
            <>
              <ChevronUp aria-hidden="true" /> Show less
            </>
          ) : (
            <>
              <ChevronDown aria-hidden="true" /> Show all
            </>
          )}
        </Button>
      )}
    </>
  )
}

/** The side panel's tab label: "Artifacts" and the count when any. */
export function ArtifactsTabLabel({ count }: { count: number | undefined }) {
  return (
    <>
      Artifacts
      {count !== undefined && count > 0 && (
        <span className="ml-1 rounded-full bg-muted px-1.5 text-[0.6875rem] text-muted-foreground tabular-nums">
          {count}
        </span>
      )}
    </>
  )
}
