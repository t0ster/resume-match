import { MousePointerClick } from "lucide-react"
import { cn } from "cn"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import { Kbd } from "#components/ui/kbd"

/** Reading pane placeholder while no job is open. */
export function NoJobOpen({
  resumeTitle,
  className,
}: {
  resumeTitle: string | undefined
  className?: string
}) {
  return (
    <Empty className={cn("flex-1", className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <MousePointerClick aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>No job open</EmptyTitle>
        <EmptyDescription>
          Pick a job to see how{" "}
          {resumeTitle ? `“${resumeTitle}”` : "your resume"} fits it, criterion
          by criterion. Press <Kbd>j</Kbd> to open the first one.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
