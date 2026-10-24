import type { LucideIcon } from "lucide-react"
import type { Stage } from "@repo/backend/api/client"
import {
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
import { stages } from "../../model/display"
import { folderTitle, sameFolder } from "../../model/folders"
import type { Folder, FolderCount } from "../../model/folders"
import type { ResumePickerItem } from "../../model/types"
import { FolderLink } from "./folder-link"
import { ResumePicker } from "./resume-picker"

const stageIcons: Record<Stage, LucideIcon> = {
  applied: Send,
  interviewing: MessagesSquare,
  offer: Handshake,
  accepted: CircleCheckBig,
  rejected: CircleSlash,
  withdrawn: Undo2,
}

/** Resume picker, folders and pipeline stages. */
export function AppSidebar({
  resumes,
  resumeId,
  onResumeChange,
  folder,
  onFolderChange,
  countOf,
  className,
}: {
  resumes: ReadonlyArray<ResumePickerItem>
  resumeId: string | undefined
  onResumeChange: (resumeId: string) => void
  folder: Folder
  onFolderChange: (folder: Folder) => void
  /** Undefined while no job list is shown. */
  countOf: ((folder: Folder) => FolderCount) | undefined
  className?: string
}) {
  const link = (target: Folder) => ({
    name: folderTitle(target),
    count: countOf?.(target),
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
          Resume
        </p>
        <ResumePicker
          resumes={resumes}
          resumeId={resumeId}
          onChange={onResumeChange}
        />
      </div>

      <ul className="space-y-0.5 pr-3">
        <FolderLink
          icon={<Inbox aria-hidden="true" />}
          countUnseen
          {...link({ kind: "inbox" })}
        />
        <FolderLink
          icon={<Star aria-hidden="true" />}
          {...link({ kind: "starred" })}
        />
        <FolderLink
          icon={<EyeOff aria-hidden="true" />}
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
          <FolderLink
            icon={<Layers aria-hidden="true" />}
            {...link({ kind: "all" })}
          />
          {stages.map((stage) => {
            const Icon = stageIcons[stage]
            return (
              <FolderLink
                key={stage}
                icon={<Icon aria-hidden="true" />}
                {...link({ kind: "stage", stage })}
              />
            )
          })}
        </ul>
      </section>
    </nav>
  )
}
