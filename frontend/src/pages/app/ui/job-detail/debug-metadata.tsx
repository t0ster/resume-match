import { ChevronRight } from "lucide-react"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "#components/ui/collapsible"
import type { JobDetailFacts, ResumeMatchItem } from "../../model/types"

/**
 * Development-only raw classifier results under their storage column names: the job's from the
 * detail read, the inspected match's from the job list read. Both return `{}` for a NULL column.
 */
export function DebugMetadata({
  detail,
  match,
}: {
  detail: JobDetailFacts
  /** The inspected resume's list match; undefined when the job has none. */
  match: ResumeMatchItem | undefined
}) {
  return (
    <section aria-labelledby="debug-metadata-heading">
      <Collapsible>
        <h3 id="debug-metadata-heading" className="text-sm font-semibold">
          <CollapsibleTrigger className="group inline-flex min-h-6 items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
            <ChevronRight
              aria-hidden="true"
              className="size-4 transition-transform group-data-panel-open:rotate-90"
            />
            Debug metadata
          </CollapsibleTrigger>
        </h3>
        <CollapsibleContent className="mt-3 space-y-4">
          <RawColumn
            name="jobs.classifier_results"
            value={detail.jobClassifierResults}
          />
          <RawColumn
            name="resume_version_jobs.classifier_results"
            value={match?.classifiers ?? null}
            missing="No match for the inspected resume."
          />
          <p className="text-xs text-muted-foreground">
            Both reads return {"{}"} when a column is NULL.
          </p>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

function RawColumn({
  name,
  value,
  missing,
}: {
  name: string
  value: object | null
  missing?: string
}) {
  return (
    <div className="space-y-1">
      <p className="font-mono text-xs font-semibold">{name}</p>
      {value === null ? (
        <p className="text-xs text-muted-foreground">{missing}</p>
      ) : (
        <pre className="overflow-x-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-5">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  )
}
