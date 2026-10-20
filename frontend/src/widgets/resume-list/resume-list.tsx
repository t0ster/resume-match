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
import { resumesQueryOptions } from "#features/profile/api/profile.queries"
import {
  resumeCountryName,
  resumeStatusLabel,
} from "#features/profile/profile-options"

/**
 * Resume list widget: the user's resumes with country and status, read from the resume list
 * query (polled while any resume is processing). Reports selection and requests to add one.
 */
export function ResumeList({
  selectedId,
  onSelect,
  onAddRequest,
}: {
  /** Highlighted resume; undefined while the add form is shown. */
  selectedId: string | undefined
  onSelect: (candidateId: string) => void
  onAddRequest: () => void
}) {
  const { data: resumes } = useSuspenseQuery(resumesQueryOptions)
  const hydrated = useHydrated()

  return (
    <aside aria-label="Resumes" className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">
          Resumes{" "}
          <span className="ml-1 text-muted-foreground">({resumes.length})</span>
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Add another resume"
          disabled={!hydrated}
          onClick={onAddRequest}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      {resumes.length === 0 ? (
        <Empty className="border p-5">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle className="text-sm">No resumes yet</EmptyTitle>
            <EmptyDescription>
              Add a resume to keep your experience and work preferences
              together.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="space-y-2">
          {resumes.map((resume) => (
            <li key={resume.metadata.id}>
              <Button
                variant="outline"
                type="button"
                disabled={!hydrated}
                aria-pressed={selectedId === resume.metadata.id}
                onClick={() => onSelect(resume.metadata.id)}
                className="h-auto w-full items-start justify-start gap-3 p-4 text-left font-normal tracking-normal whitespace-normal normal-case aria-pressed:border-foreground aria-pressed:bg-muted"
              >
                <FileText
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium break-words">
                    {resume.title}
                  </span>
                  <span className="mt-1 block text-xs text-foreground/75">
                    {resumeCountryName(resume.metadata.country)} ·{" "}
                    {resumeStatusLabel[resume.status]}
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
