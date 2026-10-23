import type { ResumeSummary } from "@repo/backend/api/client"
import { cn } from "cn"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { utcDate } from "../../model/format"

/** Picks the resume whose job list is shown; each is named by its resume bucket title. */
export function ResumePicker({
  resumes,
  resumeId,
  onChange,
  className,
}: {
  resumes: ReadonlyArray<ResumeSummary>
  /** Undefined when the requested resume is unavailable. */
  resumeId: string | undefined
  onChange: (resumeId: string) => void
  className?: string
}) {
  return (
    <Select
      items={resumes.map((resume) => ({
        value: resume.id,
        label: resume.title,
      }))}
      value={resumeId ?? null}
      onValueChange={(value) => value && onChange(value)}
    >
      <SelectTrigger aria-label="Resume" className={cn("w-full", className)}>
        <SelectValue placeholder="Choose a resume" />
      </SelectTrigger>
      <SelectContent>
        {resumes.map((resume) => (
          <SelectItem key={resume.id} value={resume.id}>
            <span className="flex min-w-0 flex-col">
              <span className="truncate">{resume.title}</span>
              <span className="text-xs text-muted-foreground">
                Added {utcDate(resume.createdAt)}
                {resume.status === "processing" && " · Processing"}
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
