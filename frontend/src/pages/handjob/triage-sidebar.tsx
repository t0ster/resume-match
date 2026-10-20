import { Fragment, useState } from "react"
import type { LucideIcon } from "lucide-react"
import {
  Archive,
  BriefcaseBusiness,
  CircleCheckBig,
  CircleSlash,
  EyeOff,
  Handshake,
  Inbox,
  Layers,
  MessagesSquare,
  Plus,
  Send,
  Sparkles,
  Star,
  Undo2,
} from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { Input } from "#components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "#components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { LabelDot } from "./fit-parts"
import {
  labelColorClasses,
  labelColors,
  sameFolder,
  stageLabels,
  stages,
} from "./model"
import type { Folder, Label, LabelColor, Resume, Stage } from "./model"

const stageIcons: Record<Stage, LucideIcon> = {
  interested: Sparkles,
  applied: Send,
  interviewing: MessagesSquare,
  offer: Handshake,
  accepted: CircleCheckBig,
  rejected: CircleSlash,
  withdrawn: Undo2,
}

export interface FolderCount {
  total: number
  unseen: number
}

/** Resume picker, folders, pipeline stages and labels. */
export function TriageSidebar({
  resumes,
  resumeId,
  onResumeChange,
  labels,
  folder,
  onFolderChange,
  countOf,
  onCreateLabel,
  className,
}: {
  resumes: Array<Resume>
  resumeId: string
  onResumeChange: (resumeId: string) => void
  labels: Array<Label>
  folder: Folder
  onFolderChange: (folder: Folder) => void
  countOf: (folder: Folder) => FolderCount
  onCreateLabel: (name: string, color: LabelColor) => void
  className?: string
}) {
  const item = (
    target: Folder,
    icon: React.ReactNode,
    name: string,
    unseenCount = false
  ) => {
    const count = countOf(target)
    const shown = unseenCount ? count.unseen : count.total
    const active = sameFolder(folder, target)
    return (
      <li>
        <button
          type="button"
          aria-current={active ? "page" : undefined}
          onClick={() => onFolderChange(target)}
          className={cn(
            "flex h-8 w-full items-center gap-3 pr-3 pl-5 text-left text-sm text-sidebar-foreground/80 transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/40",
            active &&
              "bg-sidebar-primary/10 font-semibold text-sidebar-foreground hover:bg-sidebar-primary/15",
            unseenCount &&
              count.unseen > 0 &&
              "font-semibold text-sidebar-foreground"
          )}
        >
          {icon}
          <span className="flex-1 truncate">{name}</span>
          {shown > 0 && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {shown}
            </span>
          )}
        </button>
      </li>
    )
  }

  const icon = (Icon: LucideIcon) => (
    <Icon aria-hidden="true" className="size-4 shrink-0" />
  )

  return (
    <nav
      aria-label="Job folders"
      className={cn(
        "flex min-h-0 flex-col gap-5 overflow-y-auto pb-6",
        className
      )}
    >
      <div className="px-5 pt-1">
        <p className="mb-1 text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase">
          Matching resume
        </p>
        <ResumePicker
          resumes={resumes}
          resumeId={resumeId}
          onChange={onResumeChange}
        />
      </div>

      <ul className="space-y-0.5 pr-3">
        {item({ kind: "inbox" }, icon(Inbox), "Inbox", true)}
        {item({ kind: "starred" }, icon(Star), "Starred")}
        {item({ kind: "all" }, icon(Layers), "All jobs")}
        {item({ kind: "hidden" }, icon(EyeOff), "Hidden")}
      </ul>

      <section aria-labelledby="pipeline-heading">
        <h2
          id="pipeline-heading"
          className="mb-1 flex items-center gap-2 px-5 text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase"
        >
          <BriefcaseBusiness aria-hidden="true" className="size-3.5" />
          Pipeline
        </h2>
        <ul className="space-y-0.5 pr-3">
          {stages.map((stage) => (
            <Fragment key={stage}>
              {item(
                { kind: "stage", stage },
                icon(stageIcons[stage]),
                stageLabels[stage]
              )}
            </Fragment>
          ))}
        </ul>
      </section>

      <section aria-labelledby="labels-heading">
        <div className="mb-1 flex items-center justify-between pr-3 pl-5">
          <h2
            id="labels-heading"
            className="flex items-center gap-2 text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase"
          >
            <Archive aria-hidden="true" className="size-3.5" />
            Labels
          </h2>
          <CreateLabel onCreate={onCreateLabel} />
        </div>
        <ul className="space-y-0.5 pr-3">
          {labels.map((label) => (
            <Fragment key={label.id}>
              {item(
                { kind: "label", labelId: label.id },
                <span className="flex size-4 items-center justify-center">
                  <LabelDot label={label} />
                </span>,
                label.name
              )}
            </Fragment>
          ))}
        </ul>
      </section>
    </nav>
  )
}

export function ResumePicker({
  resumes,
  resumeId,
  onChange,
  className,
}: {
  resumes: Array<Resume>
  resumeId: string
  onChange: (resumeId: string) => void
  className?: string
}) {
  return (
    <Select
      items={resumes.map((resume) => ({
        value: resume.id,
        label: resume.title,
      }))}
      value={resumeId}
      onValueChange={(value) => value && onChange(value)}
    >
      <SelectTrigger
        aria-label="Matching resume"
        className={cn("w-full", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {resumes.map((resume) => (
          <SelectItem key={resume.id} value={resume.id}>
            {resume.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function CreateLabel({
  onCreate,
}: {
  onCreate: (name: string, color: LabelColor) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [color, setColor] = useState<LabelColor>("sky")

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setName("")
      }}
    >
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-xs" aria-label="Create label">
            <Plus aria-hidden="true" />
          </Button>
        }
      />
      <PopoverContent align="start" side="right" className="w-64">
        <PopoverTitle className="text-sm font-semibold">New label</PopoverTitle>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!name.trim()) return
            onCreate(name, color)
            setOpen(false)
            setName("")
          }}
        >
          <Input
            autoFocus
            aria-label="Label name"
            placeholder="e.g. Follow up"
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
          />
          <fieldset>
            <legend className="mb-2 text-xs text-muted-foreground">
              Color
            </legend>
            <div className="flex gap-2">
              {labelColors.map((option) => (
                <label key={option} className="cursor-pointer">
                  <input
                    type="radio"
                    name="label-color"
                    value={option}
                    checked={color === option}
                    onChange={() => setColor(option)}
                    className="peer sr-only"
                  />
                  <span className="sr-only">{option}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "block size-5 ring-offset-2 ring-offset-popover peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                      labelColorClasses[option].dot
                    )}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <Button
            type="submit"
            size="sm"
            className="w-full"
            disabled={!name.trim()}
          >
            Create
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
