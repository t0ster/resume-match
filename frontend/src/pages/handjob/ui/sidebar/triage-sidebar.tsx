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
  Send,
  Star,
  Undo2,
} from "lucide-react"
import { cn } from "cn"
import { stageLabels } from "../../model/display"
import { sameFolder } from "../../model/folders"
import type { Folder } from "../../model/folders"
import { stages } from "../../model/types"
import type { Candidate, Label, LabelColor, Stage } from "../../model/types"
import { LabelDot } from "../shared/label-chip"
import { CreateLabel } from "./create-label"
import { FolderLink } from "./folder-link"
import type { FolderCount } from "./folder-link"
import { CandidatePicker } from "./candidate-picker"

const stageIcons: Record<Stage, LucideIcon> = {
  applied: Send,
  interviewing: MessagesSquare,
  offer: Handshake,
  accepted: CircleCheckBig,
  rejected: CircleSlash,
  withdrawn: Undo2,
}

/** Candidate picker, folders, pipeline stages and labels. */
export function TriageSidebar({
  candidates,
  candidateId,
  onCandidateChange,
  labels,
  folder,
  onFolderChange,
  countOf,
  onCreateLabel,
  className,
}: {
  candidates: Array<Candidate>
  candidateId: string
  onCandidateChange: (candidateId: string) => void
  labels: Array<Label>
  folder: Folder
  onFolderChange: (folder: Folder) => void
  countOf: (folder: Folder) => FolderCount
  onCreateLabel: (name: string, color: LabelColor) => void
  className?: string
}) {
  const link = (target: Folder) => ({
    count: countOf(target),
    active: sameFolder(folder, target),
    onSelect: () => onFolderChange(target),
  })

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
          Candidate
        </p>
        <CandidatePicker
          candidates={candidates}
          candidateId={candidateId}
          onChange={onCandidateChange}
        />
      </div>

      <ul className="space-y-0.5 pr-3">
        <FolderLink
          icon={<Inbox aria-hidden="true" />}
          name="Inbox"
          countUnseen
          {...link({ kind: "inbox" })}
        />
        <FolderLink
          icon={<Star aria-hidden="true" />}
          name="Starred"
          {...link({ kind: "starred" })}
        />
        <FolderLink
          icon={<Layers aria-hidden="true" />}
          name="All jobs"
          {...link({ kind: "all" })}
        />
        <FolderLink
          icon={<EyeOff aria-hidden="true" />}
          name="Hidden"
          {...link({ kind: "hidden" })}
        />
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
          {stages.map((stage) => {
            const Icon = stageIcons[stage]
            return (
              <FolderLink
                key={stage}
                icon={<Icon aria-hidden="true" />}
                name={stageLabels[stage]}
                {...link({ kind: "stage", stage })}
              />
            )
          })}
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
            <FolderLink
              key={label.id}
              icon={<LabelDot label={label} />}
              name={label.name}
              {...link({ kind: "label", labelId: label.id })}
            />
          ))}
        </ul>
      </section>
    </nav>
  )
}
