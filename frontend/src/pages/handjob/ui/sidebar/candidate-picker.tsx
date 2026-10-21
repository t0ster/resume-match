import { cn } from "cn"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import type { Candidate } from "../../model/types"

/** Picks the candidate whose job list is shown. */
export function CandidatePicker({
  candidates,
  candidateId,
  onChange,
  className,
}: {
  candidates: Array<Candidate>
  candidateId: string
  onChange: (candidateId: string) => void
  className?: string
}) {
  return (
    <Select
      items={candidates.map((candidate) => ({
        value: candidate.id,
        label: candidate.title,
      }))}
      value={candidateId}
      onValueChange={(value) => value && onChange(value)}
    >
      <SelectTrigger aria-label="Candidate" className={cn("w-full", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {candidates.map((candidate) => (
          <SelectItem key={candidate.id} value={candidate.id}>
            {candidate.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
