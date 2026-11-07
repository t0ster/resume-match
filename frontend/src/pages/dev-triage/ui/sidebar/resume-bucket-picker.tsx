import { cn } from "cn"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import type { ResumeBucket } from "../../model/types"

/** Picks the resume bucket whose original resume's job list is shown. */
export function ResumeBucketPicker({
  buckets,
  bucketId,
  onChange,
  className,
}: {
  buckets: Array<ResumeBucket>
  bucketId: string
  onChange: (bucketId: string) => void
  className?: string
}) {
  return (
    <Select
      items={buckets.map((bucket) => ({
        value: bucket.id,
        label: bucket.title,
      }))}
      value={bucketId}
      onValueChange={(value) => value && onChange(value)}
    >
      <SelectTrigger aria-label="Resume" className={cn("w-full", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {buckets.map((bucket) => (
            <SelectItem key={bucket.id} value={bucket.id}>
              {bucket.title}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
