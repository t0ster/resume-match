import { Suspense } from "react"
import {
  QueryErrorResetBoundary,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { CatchBoundary, useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { LoaderCircle, Trash2 } from "lucide-react"
import { Button } from "#components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "#components/ui/alert-dialog"
import { Separator } from "#components/ui/separator"
import { deleteCandidate } from "#pages/dev-profile/api/profile.functions.ts"
import {
  candidateQueryOptions,
  candidatesQueryOptions,
} from "#pages/dev-profile/api/profile.queries.ts"
import {
  countryName,
  resumeStatusLabel,
  workArrangementLabels,
} from "#pages/dev-profile/profile-options.ts"
import { ResumeMarkdown } from "./resume-markdown"

/**
 * Candidate detail panel: one candidate's title, preferences and root resume Markdown, with
 * removal. Loads in its own Suspense and error boundaries (streamed during SSR); the candidate
 * query polls while the resume is processing. Reports removal after the candidate list is
 * refreshed.
 */
export function CandidateDetail({
  candidateId,
  onRemoved,
}: {
  candidateId: string
  onRemoved: (candidate: { title: string }) => void
}) {
  return (
    <QueryErrorResetBoundary>
      {({ reset }) => (
        <CatchBoundary
          getResetKey={() => candidateId}
          errorComponent={({ reset: resetBoundary }) => (
            <Card>
              <CardContent role="alert" className="space-y-3 text-sm">
                <p className="text-red-700 dark:text-red-300">
                  This candidate could not be loaded.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    reset()
                    resetBoundary()
                  }}
                >
                  Try again
                </Button>
              </CardContent>
            </Card>
          )}
        >
          <Suspense
            fallback={
              <Card>
                <CardContent>
                  <ResumeLoading label="Loading candidate…" />
                </CardContent>
              </Card>
            }
          >
            <CandidateDetailCard
              candidateId={candidateId}
              onRemoved={onRemoved}
            />
          </Suspense>
        </CatchBoundary>
      )}
    </QueryErrorResetBoundary>
  )
}

function CandidateDetailCard({
  candidateId,
  onRemoved,
}: {
  candidateId: string
  onRemoved: (candidate: { title: string }) => void
}) {
  const { data: candidate } = useSuspenseQuery(
    candidateQueryOptions(candidateId)
  )
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const remove = useServerFn(deleteCandidate)

  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { candidateId } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: candidatesQueryOptions.queryKey,
      })
      onRemoved({ title: candidate?.title ?? "Candidate" })
      // After the parent stops showing this candidate, so nothing refetches it.
      queryClient.removeQueries({
        queryKey: candidateQueryOptions(candidateId).queryKey,
      })
    },
  })

  if (!candidate) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          This candidate is no longer available.
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
            Candidate · {resumeStatusLabel[candidate.resume.status]}
          </p>
          <CardTitle className="break-words normal-case">
            <h2>{candidate.title}</h2>
          </CardTitle>
        </div>
        <AlertDialog>
          <AlertDialogTrigger
            disabled={!hydrated || deleteMutation.isPending}
            render={
              <Button
                variant="destructive"
                size="sm"
                className="text-red-700 dark:text-red-300"
              />
            }
          >
            <Trash2 aria-hidden="true" />
            {deleteMutation.isPending ? "Removing…" : "Remove"}
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove this candidate?</AlertDialogTitle>
              <AlertDialogDescription className="break-words">
                {candidate.title}, its resume and work preferences will be
                removed from your profile.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep candidate</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                className="text-red-700 dark:text-red-300"
                onClick={() => deleteMutation.mutate()}
              >
                Remove candidate
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardHeader>
      <CardContent className="space-y-6">
        {deleteMutation.isError && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            This candidate could not be removed. Please try again.
          </p>
        )}
        <Separator />
        <dl className="grid gap-5 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Country of residence</dt>
            <dd className="mt-1">{countryName(candidate.metadata.country)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Work arrangements</dt>
            <dd className="mt-1">
              {workArrangementLabels(candidate.metadata.locationTypes)}
            </dd>
          </div>
        </dl>
        {candidate.resume.status === "processing" ? (
          <ResumeLoading label="Getting your resume ready…" />
        ) : (
          <ResumeMarkdown markdown={candidate.resume.markdown} />
        )}
      </CardContent>
    </Card>
  )
}

function ResumeLoading({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle
        className="size-4 animate-spin motion-reduce:animate-none"
        aria-hidden="true"
      />
      {label}
    </p>
  )
}
