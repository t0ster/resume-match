import { Fragment } from "react"
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "#components/ui/dropdown-menu"
import type { ResumePickerItem } from "../../model/types"
import type { appliedVersionChoices } from "../../model/resume-scope"

type VersionId = ResumePickerItem["versions"][number]["id"]

/** Menu items choosing the resume version a job was applied with, one group per resume. */
export function AppliedVersionItems({
  choices,
  shownVersionId,
  currentVersionId,
  onSelect,
}: {
  choices: ReturnType<typeof appliedVersionChoices>
  /** The version shown in the job's detail; marked as the likely one. */
  shownVersionId: string | undefined
  /** The recorded version; marked as current. */
  currentVersionId: string | null
  onSelect: (versionId: VersionId) => void
}) {
  return choices.map(({ resume, versions }, index) => (
    <Fragment key={resume.id}>
      {index > 0 && <DropdownMenuSeparator />}
      <DropdownMenuGroup>
        <DropdownMenuLabel>{resume.title}</DropdownMenuLabel>
        {versions.map((version) => (
          <DropdownMenuItem
            key={version.id}
            onClick={() => onSelect(version.id)}
          >
            <span className="truncate">{version.title}</span>
            {version.id === currentVersionId ? (
              <span className="ml-auto text-xs text-muted-foreground">
                Current
              </span>
            ) : (
              version.id === shownVersionId && (
                <span className="ml-auto text-xs text-muted-foreground">
                  Shown
                </span>
              )
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </Fragment>
  ))
}
