import type { MatchingScope } from "@repo/backend/profile/schema"
import { Input } from "#components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"

export function MatchingScopeFields({
  kind,
  jobId,
  disabled,
  onKindChange,
  onJobIdChange,
}: {
  kind: MatchingScope["kind"]
  jobId: string
  disabled: boolean
  onKindChange: (kind: MatchingScope["kind"]) => void
  onJobIdChange: (jobId: string) => void
}) {
  return (
    <div className="space-y-2">
      <Select
        value={kind}
        disabled={disabled}
        items={[
          { value: "global", label: "All jobs" },
          { value: "job", label: "This job only" },
        ]}
        onValueChange={(value) => {
          if (value === "global" || value === "job") onKindChange(value)
        }}
      >
        <SelectTrigger aria-label="Use for">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="global">All jobs</SelectItem>
            <SelectItem value="job">This job only</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      {kind === "job" && (
        <Input
          aria-label="Job ID"
          placeholder="Raw job ID"
          value={jobId}
          disabled={disabled}
          onChange={(event) => onJobIdChange(event.target.value)}
        />
      )}
    </div>
  )
}
