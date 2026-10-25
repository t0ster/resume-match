import { FolderOpen, Inbox, ListFilter } from "lucide-react"
import { Button } from "#components/ui/button"
import {
  prototypeBuckets,
  prototypeJobs,
} from "./bucket-matches-prototype-data"
import type {
  PrototypeBucket,
  PrototypeListVariant,
} from "./bucket-matches-prototype-data"

/** The proposals differ in where bucket selection lives and whether it owns or filters jobs. */
export function PrototypeScopeNavigation({
  variant,
  bucket,
  viewBucket,
  onBucketChange,
  onViewChange,
}: {
  variant: PrototypeListVariant
  bucket: PrototypeBucket
  viewBucket: PrototypeBucket | null
  onBucketChange: (bucket: PrototypeBucket) => void
  onViewChange: (bucket: PrototypeBucket | null) => void
}) {
  return (
    <aside
      aria-label="Job list scope"
      className="shrink-0 space-y-4 border-b p-4 lg:w-56 lg:border-b-0"
    >
      <p className="text-[10px] font-semibold tracking-widest text-muted-foreground uppercase">
        {variant === "bucket" ? "Resume workspaces" : "Your job library"}
      </p>
      {variant !== "bucket" && (
        <Button
          variant={viewBucket === null ? "secondary" : "ghost"}
          aria-pressed={viewBucket === null}
          onClick={() => onViewChange(null)}
          className="w-full justify-start gap-2 px-3 tracking-normal normal-case"
        >
          <Inbox aria-hidden="true" />
          All your jobs
          <span className="ml-auto">{prototypeJobs.length}</span>
        </Button>
      )}
      {variant === "user" ? (
        <div className="hidden space-y-3 border-t pt-4 text-xs leading-5 text-muted-foreground lg:block">
          <p className="font-medium text-foreground">
            Buckets don’t divide the inbox.
          </p>
          <p>
            Open any job, then choose which bucket’s resumes to compare in the
            reading pane.
          </p>
          <p>Applied status follows the job across every bucket.</p>
        </div>
      ) : (
        <div>
          {variant === "views" && (
            <p className="mb-2 flex items-center gap-2 text-xs font-medium">
              <ListFilter aria-hidden="true" className="size-3.5" />
              Bucket views
            </p>
          )}
          <div className="flex flex-wrap gap-2 lg:flex-col">
            {prototypeBuckets.map((item) => {
              const selected =
                (variant === "bucket" ? bucket : viewBucket)?.id === item.id
              const count = prototypeJobs.filter((job) =>
                job.bucketIds.includes(item.id)
              ).length
              return (
                <Button
                  key={item.id}
                  variant={selected ? "secondary" : "ghost"}
                  aria-pressed={selected}
                  aria-label={`${variant === "bucket" ? "Open" : "Filter by"} ${item.title}`}
                  onClick={() =>
                    variant === "bucket"
                      ? onBucketChange(item)
                      : onViewChange(item)
                  }
                  className="h-auto flex-1 items-start justify-start gap-2 px-3 py-3 text-left tracking-normal whitespace-normal normal-case lg:w-full"
                >
                  <FolderOpen aria-hidden="true" className="mt-0.5" />
                  <span className="flex-1">
                    <span className="block text-xs">{item.title}</span>
                    <span className="mt-1 block text-[11px] font-normal text-muted-foreground">
                      {count} jobs
                      {variant === "bucket" &&
                        ` · ${item.resumes.length} resumes`}
                    </span>
                  </span>
                </Button>
              )
            })}
          </div>
          <p className="mt-4 hidden border-t pt-4 text-xs leading-5 text-muted-foreground lg:block">
            {variant === "bucket"
              ? "Each workspace has its own jobs and application status. Applying in one bucket does not update another."
              : "Views filter one shared library. A job can appear in several views, but its application status stays shared."}
          </p>
        </div>
      )}
      <p className="hidden text-[11px] leading-5 text-muted-foreground lg:block">
        Try Fans API: it appears in both buckets.
      </p>
    </aside>
  )
}
