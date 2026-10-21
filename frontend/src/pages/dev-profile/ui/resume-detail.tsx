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
import { deleteResumeBucket } from "#pages/dev-profile/api/profile.functions.ts"
import {
  resumeQueryOptions,
  resumeBucketsQueryOptions,
} from "#pages/dev-profile/api/profile.queries.ts"
import {
  countryName,
  resumeStatusLabel,
  workArrangementLabels,
} from "#pages/dev-profile/profile-options.ts"
import { ResumeMarkdown } from "./resume-markdown"

/**
 * Resume bucket detail panel: one bucket's title, and its original resume's preferences and
 * Markdown, with removal. Loads in its own Suspense and error boundaries (streamed during SSR);
 * the resume query polls while the resume is processing. Reports removal after the bucket list
 * is refreshed.
 */
export function ResumeDetail({
  bucketId,
  resumeId,
  title,
  onRemoved,
}: {
  bucketId: string
  resumeId: string
  title: string
  onRemoved: (resume: { title: string }) => void
}) {
  return (
    <QueryErrorResetBoundary>
      {({ reset }) => (
        <CatchBoundary
          getResetKey={() => resumeId}
          errorComponent={({ reset: resetBoundary }) => (
            <Card>
              <CardContent role="alert" className="space-y-3 text-sm">
                <p className="text-red-700 dark:text-red-300">
                  This resume could not be loaded.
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
                  <ResumeLoading label="Loading resume…" />
                </CardContent>
              </Card>
            }
          >
            <ResumeDetailCard
              bucketId={bucketId}
              resumeId={resumeId}
              title={title}
              onRemoved={onRemoved}
            />
          </Suspense>
        </CatchBoundary>
      )}
    </QueryErrorResetBoundary>
  )
}

function ResumeDetailCard({
  bucketId,
  resumeId,
  title,
  onRemoved,
}: {
  bucketId: string
  resumeId: string
  title: string
  onRemoved: (resume: { title: string }) => void
}) {
  const { data: resume } = useSuspenseQuery(resumeQueryOptions(resumeId))
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const remove = useServerFn(deleteResumeBucket)

  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { bucketId } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: resumeBucketsQueryOptions.queryKey,
      })
      onRemoved({ title })
      // After the parent stops showing this resume, so nothing refetches it.
      queryClient.removeQueries({
        queryKey: resumeQueryOptions(resumeId).queryKey,
      })
    },
  })

  if (!resume) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          This resume is no longer available.
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
            Resume · {resumeStatusLabel[resume.status]}
          </p>
          <CardTitle className="break-words normal-case">
            <h2>{title}</h2>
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
              <AlertDialogTitle>Remove this resume?</AlertDialogTitle>
              <AlertDialogDescription className="break-words">
                {title} and its work preferences will be removed from your
                profile.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep resume</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                className="text-red-700 dark:text-red-300"
                onClick={() => deleteMutation.mutate()}
              >
                Remove resume
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardHeader>
      <CardContent className="space-y-6">
        {deleteMutation.isError && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            This resume could not be removed. Please try again.
          </p>
        )}
        <Separator />
        <dl className="grid gap-5 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Country of residence</dt>
            <dd className="mt-1">{countryName(resume.country)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Work arrangements</dt>
            <dd className="mt-1">
              {workArrangementLabels(resume.locationTypes)}
            </dd>
          </div>
        </dl>
        {resume.status === "processing" ? (
          <ResumeLoading label="Getting your resume ready…" />
        ) : (
          <ResumeMarkdown markdown={resume.markdown} />
        )}
      </CardContent>
    </Card>
  )
}

function ResumeLoading({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      {label}
    </p>
  )
}
