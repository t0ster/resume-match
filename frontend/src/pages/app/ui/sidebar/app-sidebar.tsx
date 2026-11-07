import type { LucideIcon } from "lucide-react"
import type { Stage } from "@repo/backend/job-list/schema"
import {
  Archive,
  BriefcaseBusiness,
  CircleCheckBig,
  CircleSlash,
  Handshake,
  Inbox,
  Layers,
  MessagesSquare,
  Send,
  Star,
  Trash2,
  Undo2,
} from "lucide-react"
import { cn } from "cn"
import { stages } from "../../model/display"
import { folderTitle, sameFolder } from "../../model/folders"
import type { Folder, FolderCount } from "../../model/folders"
import type { ResumePickerItem } from "../../model/types"
import { FolderLink } from "./folder-link"
import { ResumeList } from "./resume-list"
import { CreateLabel } from "./create-label"
import { useLabelCatalog } from "../../state/label-catalog"
import { LabelDot } from "../shared/label-chip"

const stageIcons: Record<Stage, LucideIcon> = {
  applied: Send,
  interviewing: MessagesSquare,
  offer: Handshake,
  accepted: CircleCheckBig,
  rejected: CircleSlash,
  withdrawn: Undo2,
}

/**
 * Resume scopes, folders and pipeline stages; folder counts follow the scope. Collapsed, it is
 * an icon rail: headings become rules and names move to tooltips.
 */
export function AppSidebar({
  resumes,
  resumeId,
  onResumeChange,
  countOfResume,
  folder,
  onFolderChange,
  countOf,
  collapsed,
  className,
}: {
  resumes: ReadonlyArray<ResumePickerItem>
  /** Undefined for All resumes. */
  resumeId: string | undefined
  onResumeChange: (resumeId: string | undefined) => void
  /** Jobs in a resume scope; undefined while no job list is shown. */
  countOfResume: ((resumeId: string | undefined) => number) | undefined
  folder: Folder
  onFolderChange: (folder: Folder) => void
  /** Undefined while no job list is shown. */
  countOf: ((folder: Folder) => FolderCount) | undefined
  collapsed: boolean
  className?: string
}) {
  const labels = useLabelCatalog()
  const link = (target: Folder) => ({
    name: folderTitle(target, labels),
    count: countOf?.(target),
    active: sameFolder(folder, target),
    onSelect: () => onFolderChange(target),
    collapsed,
  })
  const list = collapsed ? "space-y-0.5 px-2" : "space-y-0.5 pr-3"
  const rule = <hr className="mx-3 border-sidebar-border" />

  return (
    <nav
      aria-label="Resumes and job folders"
      className={cn(
        "flex min-h-0 flex-col overflow-y-auto pb-6",
        collapsed ? "gap-3" : "gap-5",
        className
      )}
    >
      <div className={collapsed ? "px-2" : "pt-1"}>
        <ResumeList
          resumes={resumes}
          resumeId={resumeId}
          onChange={onResumeChange}
          countOf={countOfResume}
          collapsed={collapsed}
        />
      </div>
      {/* Resume scopes filter every folder below; the rule keeps them from reading as folders. */}
      <hr
        className={cn("border-sidebar-border", collapsed ? "mx-3" : "mx-5")}
      />

      <ul className={list}>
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
          icon={<Archive aria-hidden="true" />}
          {...link({ kind: "archive" })}
        />
        <FolderLink
          icon={<Trash2 aria-hidden="true" />}
          {...link({ kind: "trash" })}
        />
      </ul>

      <section aria-labelledby="pipeline-heading">
        {collapsed && rule}
        <h2
          id="pipeline-heading"
          className={cn(
            "mb-1 flex items-center gap-2 px-5 text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase",
            collapsed && "sr-only"
          )}
        >
          <BriefcaseBusiness aria-hidden="true" className="size-3.5" />
          Pipeline
        </h2>
        <ul className={list}>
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
      <section aria-labelledby="labels-heading">
        {collapsed && rule}
        <div
          className={cn(
            "mb-1 flex items-center justify-between pr-4 pl-5",
            collapsed && "sr-only"
          )}
        >
          <h2
            id="labels-heading"
            className="text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase"
          >
            Labels
          </h2>
          {/* No room on the rail; expand to create a label. */}
          {!collapsed && <CreateLabel />}
        </div>
        <ul className={list}>
          {labels.map((label) => (
            <FolderLink
              key={label.id}
              icon={<LabelDot label={label} />}
              {...link({ kind: "label", labelId: label.id })}
            />
          ))}
        </ul>
      </section>
    </nav>
  )
}
