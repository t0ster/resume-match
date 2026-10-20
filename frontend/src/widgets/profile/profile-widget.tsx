import { Suspense, useState } from "react"
import {
  QueryErrorResetBoundary,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { CatchBoundary, useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { FileText, LoaderCircle, Plus, Trash2, UserRound } from "lucide-react"
import type {
  CandidateSummary,
  CreateCandidateInput,
} from "@repo/backend/api/client"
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import { ResumeMarkdown } from "./resume-markdown"
import { ResumeUploadForm, type ResumeUploadInput } from "./resume-upload-form"
import { Separator } from "#components/ui/separator"
import {
  createResume,
  deleteResume,
} from "#features/profile/api/profile.functions"
import {
  resumeQueryOptions,
  resumesQueryOptions,
} from "#features/profile/api/profile.queries"
import { resumeCountryOptions, resumeWorkArrangements } from "./profile-options"

type ProfileView = { kind: "create" } | { kind: "resume"; id: string }

function countryName(code: string | undefined) {
  if (!code) return "Country not set"
  return (
    resumeCountryOptions.find((country) => country.code === code)?.name ?? code
  )
}

function arrangementLabels(resume: CandidateSummary) {
  return resumeWorkArrangements
    .filter((option) => resume.metadata.locationTypes?.includes(option.value))
    .map((option) => option.label)
    .join(", ")
}

/** The file as the backend accepts it: PDF as base64, Markdown and plain text as Markdown. */
async function resumeOf({
  file,
  format,
}: ResumeUploadInput): Promise<CreateCandidateInput["resume"]> {
  if (format !== "pdf") return { markdown: await file.text() }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Read failed"))
    reader.readAsDataURL(file)
  })
  // "data:application/pdf;base64,<data>"
  return { pdfBase64: dataUrl.slice(dataUrl.indexOf(",") + 1) }
}

const statusLabel = { processing: "Processing", ready: "Ready" } as const

/**
 * Resume management widget backed by the profile server functions. Reads the resume list from
 * the route-preloaded query cache; the selected resume streams in its own Suspense boundary and
 * is polled while processing.
 */
export function ProfileWidget() {
  const { data: resumes } = useSuspenseQuery(resumesQueryOptions)
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const create = useServerFn(createResume)
  const remove = useServerFn(deleteResume)
  const [chosenView, setView] = useState<ProfileView>()
  const [announcement, setAnnouncement] = useState("")

  // Without a choice, or when the chosen resume is gone, show the first resume or the form.
  const selected =
    chosenView?.kind === "create"
      ? undefined
      : (resumes.find(
          (resume) =>
            chosenView?.kind === "resume" &&
            resume.metadata.id === chosenView.id
        ) ?? resumes.at(0))

  const createMutation = useMutation({
    mutationFn: async (input: ResumeUploadInput) =>
      create({
        data: {
          title: input.title,
          metadata: {
            // A new ID per attempt: the backend replays results per candidate ID.
            id: crypto.randomUUID(),
            country: input.country,
            locationTypes: resumeWorkArrangements
              .filter((option) => input.workArrangements.includes(option.value))
              .map((option) => option.value),
          },
          resume: await resumeOf(input),
        },
      }),
    onSuccess: async ({ candidateId }, input) => {
      await queryClient.invalidateQueries({
        queryKey: resumesQueryOptions.queryKey,
      })
      setView({ kind: "resume", id: candidateId })
      setAnnouncement(`${input.title} added.`)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (resume: CandidateSummary) =>
      remove({ data: { candidateId: resume.metadata.id } }),
    onSuccess: async (_, resume) => {
      queryClient.removeQueries({
        queryKey: resumeQueryOptions(resume.metadata.id).queryKey,
      })
      await queryClient.invalidateQueries({
        queryKey: resumesQueryOptions.queryKey,
      })
      setView(undefined)
      setAnnouncement(`${resume.title} removed.`)
    },
  })

  return (
    <main className="mx-auto min-h-svh max-w-6xl px-5 py-10 sm:px-10 sm:py-16">
      <header className="mb-10 space-y-4 border-b pb-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase">
          <UserRound className="size-4" aria-hidden="true" />
          Resume match / Profile
        </div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Your resumes
        </h1>
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">
          Add your resume and tell us where and how you want to work.
        </p>
      </header>
      <div className="grid items-start gap-8 md:grid-cols-[260px_minmax(0,1fr)]">
        <aside aria-label="Resumes" className="space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Resumes{" "}
              <span className="ml-1 text-muted-foreground">
                ({resumes.length})
              </span>
            </h2>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Add another resume"
              disabled={!hydrated}
              onClick={() => setView({ kind: "create" })}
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
                    aria-pressed={selected?.metadata.id === resume.metadata.id}
                    onClick={() =>
                      setView({ kind: "resume", id: resume.metadata.id })
                    }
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
                        {countryName(resume.metadata.country)} ·{" "}
                        {statusLabel[resume.status]}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <section className="min-w-0">
          {!selected ? (
            <ResumeUploadForm
              countries={resumeCountryOptions}
              workArrangements={resumeWorkArrangements}
              disabled={!hydrated}
              onAdd={async (input) => {
                await createMutation.mutateAsync(input)
              }}
            />
          ) : (
            <Card>
              <CardHeader className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                    Resume · {statusLabel[selected.status]}
                  </p>
                  <CardTitle className="break-words normal-case">
                    <h2>{selected.title}</h2>
                  </CardTitle>
                </div>
                <AlertDialog key={selected.metadata.id}>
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
                        {selected.title} and its work preferences will be
                        removed from your profile.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep resume</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        className="text-red-700 dark:text-red-300"
                        onClick={() => deleteMutation.mutate(selected)}
                      >
                        Remove resume
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </CardHeader>
              <CardContent className="space-y-6">
                {deleteMutation.isError && (
                  <p
                    role="alert"
                    className="text-sm text-red-700 dark:text-red-300"
                  >
                    This resume could not be removed. Please try again.
                  </p>
                )}
                <Separator />
                <dl className="grid gap-5 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">
                      Country of residence
                    </dt>
                    <dd className="mt-1">
                      {countryName(selected.metadata.country)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Work arrangements</dt>
                    <dd className="mt-1">{arrangementLabels(selected)}</dd>
                  </div>
                </dl>
                <QueryErrorResetBoundary>
                  {({ reset }) => (
                    <CatchBoundary
                      getResetKey={() => selected.metadata.id}
                      errorComponent={({ reset: resetBoundary }) => (
                        <div role="alert" className="space-y-3 text-sm">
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
                        </div>
                      )}
                    >
                      <Suspense
                        fallback={<ResumeLoading label="Loading resume…" />}
                      >
                        <ResumeBody candidateId={selected.metadata.id} />
                      </Suspense>
                    </CatchBoundary>
                  )}
                </QueryErrorResetBoundary>
              </CardContent>
            </Card>
          )}
        </section>
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </main>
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

/** The selected resume's Markdown once ready; its query polls while processing. */
function ResumeBody({ candidateId }: { candidateId: string }) {
  const { data: resume } = useSuspenseQuery(resumeQueryOptions(candidateId))
  if (!resume) {
    return (
      <p className="text-sm text-muted-foreground">
        This resume is no longer available.
      </p>
    )
  }
  if (resume.status === "processing") {
    return (
      <ResumeLoading label="Converting your resume. This can take a minute…" />
    )
  }
  return <ResumeMarkdown markdown={resume.markdown} />
}
