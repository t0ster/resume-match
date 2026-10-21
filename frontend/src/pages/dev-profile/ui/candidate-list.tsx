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
import { candidatesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import {
  countryName,
  resumeStatusLabel,
} from "#pages/dev-profile/profile-options.ts"

/**
 * Candidate list panel: the user's candidates with country and resume status, read from the
 * candidate list query (polled while any resume is processing). Reports selection and requests
 * to add one.
 */
export function CandidateList({
  selectedId,
  onSelect,
  onAddRequest,
}: {
  /** Highlighted candidate; undefined while the add form is shown. */
  selectedId: string | undefined
  onSelect: (candidateId: string) => void
  onAddRequest: () => void
}) {
  const { data: candidates } = useSuspenseQuery(candidatesQueryOptions)
  const hydrated = useHydrated()

  return (
    <aside aria-label="Candidates" className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">
          Candidates{" "}
          <span className="ml-1 text-muted-foreground">
            ({candidates.length})
          </span>
        </h2>
        <Button
          variant="ghost"
          size="sm"
          disabled={!hydrated}
          onClick={onAddRequest}
        >
          <Plus aria-hidden="true" />
          Add candidate
        </Button>
      </div>
      {candidates.length === 0 ? (
        <Empty className="border p-5">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle className="text-sm">No candidates yet</EmptyTitle>
            <EmptyDescription>
              Add a candidate to keep your resume and work preferences together.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="space-y-2">
          {candidates.map((candidate) => (
            <li key={candidate.id}>
              <Button
                variant="outline"
                type="button"
                disabled={!hydrated}
                aria-pressed={selectedId === candidate.id}
                onClick={() => onSelect(candidate.id)}
                className="h-auto w-full items-start justify-start gap-3 p-4 text-left font-normal tracking-normal whitespace-normal normal-case aria-pressed:border-foreground aria-pressed:bg-muted"
              >
                <FileText
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium break-words">
                    {candidate.title}
                  </span>
                  <span className="mt-1 block text-xs text-foreground/75">
                    {countryName(candidate.metadata.country)} ·{" "}
                    {resumeStatusLabel[candidate.resume.status]}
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
