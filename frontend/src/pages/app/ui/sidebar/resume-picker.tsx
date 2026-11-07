import { cn } from "cn"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { utcDate } from "../../model/format"
import type { ResumePickerItem } from "../../model/types"

/** The All resumes choice; Base UI treats "" as no value, and resume IDs are UUIDs. */
const allResumes = "all"

/** Compact resume scope picker (narrow screens): All resumes, then each resume by title. */
export function ResumePicker({
  resumes,
  resumeId,
  unavailable,
  onChange,
  className,
}: {
  resumes: ReadonlyArray<ResumePickerItem>
  /** Undefined for All resumes. */
  resumeId: string | undefined
  /** The requested resume is unavailable: nothing is selected. */
  unavailable: boolean
  onChange: (resumeId: string | undefined) => void
  className?: string
}) {
  return (
    <Select
      items={[
        { value: allResumes, label: "All resumes" },
        ...resumes.map((resume) => ({
          value: resume.id,
          label: resume.title,
        })),
      ]}
      value={unavailable ? null : (resumeId ?? allResumes)}
      onValueChange={(value) =>
        value !== null && onChange(value === allResumes ? undefined : value)
      }
    >
      <SelectTrigger aria-label="Resume" className={cn("w-full", className)}>
        <SelectValue placeholder="Choose a resume" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value={allResumes}>All resumes</SelectItem>
          {resumes.map((resume) => (
            <SelectItem key={resume.id} value={resume.id}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{resume.title}</span>
                <span className="text-xs text-muted-foreground">
                  Added {utcDate(resume.createdAt)}
                  {resume.status === "processing" && " · Processing"}
                  {resume.status === "failed" && " · Failed"}
                </span>
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
