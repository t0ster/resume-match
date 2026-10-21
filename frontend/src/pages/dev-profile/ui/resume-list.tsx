import { useSuspenseQuery } from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { FileText, Plus } from "lucide-react"
import { Button } from "#components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import { resumeBucketsQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import {
  countryName,
  resumeStatusLabel,
} from "#pages/dev-profile/profile-options.ts"

/**
 * Resume bucket list panel: the user's resume buckets with their original resume's country and
 * status, read from the bucket list query (polled while any resume is processing). Reports
 * selection and requests to add one.
 */
export function ResumeList({
  selectedId,
  onSelect,
  onAddRequest,
}: {
  /** Highlighted resume bucket; undefined while the add form is shown. */
  selectedId: string | undefined
  onSelect: (bucketId: string) => void
  onAddRequest: () => void
}) {
  const { data: buckets } = useSuspenseQuery(resumeBucketsQueryOptions)
  const hydrated = useHydrated()

  return (
    <aside aria-label="Resumes" className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">
          Resumes{" "}
          <span className="ml-1 text-muted-foreground">({buckets.length})</span>
        </h2>
        <Button
          variant="ghost"
          size="sm"
          disabled={!hydrated}
          onClick={onAddRequest}
        >
          <Plus aria-hidden="true" />
          Add resume
        </Button>
      </div>
      {buckets.length === 0 ? (
        <Empty className="border p-5">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle className="text-sm">No resumes yet</EmptyTitle>
            <EmptyDescription>
              Add a resume to keep it and your work preferences together.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="space-y-2">
          {buckets.map((bucket) => (
            <li key={bucket.id}>
              <Button
                variant="outline"
                type="button"
                disabled={!hydrated}
                aria-pressed={selectedId === bucket.id}
                onClick={() => onSelect(bucket.id)}
                className="h-auto w-full items-start justify-start gap-3 p-4 text-left font-normal tracking-normal whitespace-normal normal-case aria-pressed:border-foreground aria-pressed:bg-muted"
              >
                <FileText
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium break-words">
                    {bucket.title}
                  </span>
                  <span className="mt-1 block text-xs text-foreground/75">
                    {countryName(bucket.original.country)} ·{" "}
                    {resumeStatusLabel[bucket.original.status]}
                  </span>
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
