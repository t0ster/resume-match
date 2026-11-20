import { Send } from "lucide-react"
import { Button } from "#components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu"
import { appliedVersionChoices, findVersion } from "../../model/resume-scope"
import type {
  JobDetailFacts,
  JobListItem,
  ResumePickerItem,
} from "../../model/types"
import type { JobActions } from "../../state/use-job-actions"
import { AppliedVersionItems } from "../shared/applied-version-items"

/**
 * The resume version an applied job was applied with: opens it in the detail, and records,
 * changes or clears it.
 */
export function AppliedVersion({
  item,
  resumes,
  recordedTitles,
  shownVersionId,
  disabled,
  setAppliedResumeVersion,
  onShow,
}: {
  item: JobListItem
  resumes: ReadonlyArray<ResumePickerItem>
  /** The recorded version's titles, also once deleted; null while loading or when not recorded. */
  recordedTitles: JobDetailFacts["appliedResumeVersion"]
  /** The version shown in the detail; marked as the likely one. */
  shownVersionId: string | undefined
  disabled: boolean
  setAppliedResumeVersion: JobActions["setAppliedResumeVersion"]
  /** Shows a version's match and resume in the detail. */
  onShow: (resumeId: string, resumeVersionId: string) => void
}) {
  const recorded = item.appliedResumeVersionId
  const found = recorded === null ? undefined : findVersion(resumes, recorded)
  const choices = appliedVersionChoices(resumes, item.id)
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <Send aria-hidden="true" className="size-4 text-muted-foreground" />
      <span className="text-muted-foreground">Applied with</span>
      {found ? (
        <button
          type="button"
          onClick={() => onShow(found.resume.id, found.version.id)}
          className="rounded-sm font-medium underline decoration-dotted underline-offset-4 outline-none hover:decoration-solid focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {found.resume.title} · {found.version.title}
        </button>
      ) : (
        <span className="text-muted-foreground italic">
          {recorded === null
            ? "Not recorded"
            : recordedTitles
              ? `${recordedTitles.resumeTitle} · ${recordedTitles.title} (deleted)`
              : "Deleted version"}
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="xs" disabled={disabled}>
              {recorded === null ? "Set" : "Change"}
            </Button>
          }
        />
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Applied with</DropdownMenuLabel>
          </DropdownMenuGroup>
          <AppliedVersionItems
            choices={choices}
            shownVersionId={shownVersionId}
            currentVersionId={recorded}
            onSelect={(versionId) =>
              setAppliedResumeVersion(item.id, versionId)
            }
          />
          {recorded !== null && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setAppliedResumeVersion(item.id, null)}
              >
                Clear
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
