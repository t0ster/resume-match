import { CircleAlert } from "lucide-react"
import { Button } from "#components/ui/button"
import type { ReadFailure } from "../state/use-job-list"

/** Says that reading again failed and the shown data is from the last successful read. */
export function RefreshFailure({
  what,
  failure,
}: {
  /** What could not be refreshed, e.g. "job list". */
  what: string
  failure: ReadFailure
}) {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 bg-red-500/10 px-4 py-1.5 text-sm text-red-700"
    >
      <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">
        Could not refresh the {what}; showing the last loaded data.{" "}
        {failure.message}
      </span>
      <Button variant="ghost" size="xs" onClick={failure.retry}>
        Try again
      </Button>
    </div>
  )
}
