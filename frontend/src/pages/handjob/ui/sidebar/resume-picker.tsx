import { cn } from "cn"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import type { Resume } from "../../model/types"

/** Picks the resume whose original variant's job list is shown. */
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
      <SelectTrigger aria-label="Resume" className={cn("w-full", className)}>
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
