import { useState } from "react"
import { FileText, Plus, Trash2, UserRound } from "lucide-react"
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
import { ResumeDocument } from "#components/ui/resume-document"
import {
  ResumeUploadForm,
  resumeFormatLabel,
  type ResumeUploadInput,
} from "#components/ui/resume-upload-form"
import { Separator } from "#components/ui/separator"
import { resumeCountryOptions, resumeWorkArrangements } from "./profile-options"

type ProfileResume = ResumeUploadInput & { id: string }

type ProfileView = { kind: "create" } | { kind: "resume"; id: string }

function countryName(code: string) {
  return (
    resumeCountryOptions.find((country) => country.code === code)?.name ?? code
  )
}

/** Resume management widget; resume files and preferences stay in browser memory, with no backend calls. */
export function ProfileWidget() {
  const [resumes, setResumes] = useState<Array<ProfileResume>>([])
  const [view, setView] = useState<ProfileView>({ kind: "create" })
  const [announcement, setAnnouncement] = useState("")
  const selected =
    view.kind === "resume"
      ? resumes.find((resume) => resume.id === view.id)
      : undefined

  function addResume(resume: ProfileResume) {
    setResumes((current) => [...current, resume])
    setView({ kind: "resume", id: resume.id })
    setAnnouncement(`${resume.file.name} added.`)
  }

  function removeResume(resume: ProfileResume) {
    const remaining = resumes.filter((item) => item.id !== resume.id)
    setResumes(remaining)
    const next = remaining.at(0)
    setView(next ? { kind: "resume", id: next.id } : { kind: "create" })
    setAnnouncement(`${resume.file.name} removed.`)
  }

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
                <li key={resume.id}>
                  <Button
                    variant="outline"
                    type="button"
                    aria-pressed={selected?.id === resume.id}
                    onClick={() => setView({ kind: "resume", id: resume.id })}
                    className="h-auto w-full items-start justify-start gap-3 p-4 text-left font-normal tracking-normal whitespace-normal normal-case aria-pressed:border-foreground aria-pressed:bg-muted"
                  >
                    <FileText
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium break-words">
                        {resume.file.name}
                      </span>
                      <span className="mt-1 block text-xs text-foreground/75">
                        {countryName(resume.country)} ·{" "}
                        {resumeFormatLabel[resume.format]}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <section className="min-w-0">
          {view.kind === "create" ? (
            <ResumeUploadForm
              countries={resumeCountryOptions}
              workArrangements={resumeWorkArrangements}
              onAdd={(input) =>
                addResume({ ...input, id: crypto.randomUUID() })
              }
            />
          ) : selected ? (
            <Card>
              <CardHeader className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                    Resume
                  </p>
                  <CardTitle className="break-words normal-case">
                    <h2>{selected.file.name}</h2>
                  </CardTitle>
                </div>
                <AlertDialog key={selected.id}>
                  <AlertDialogTrigger
                    render={
                      <Button
                        variant="destructive"
                        size="sm"
                        className="text-red-700 dark:text-red-300"
                      />
                    }
                  >
                    <Trash2 aria-hidden="true" /> Remove
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove this resume?</AlertDialogTitle>
                      <AlertDialogDescription className="break-words">
                        {selected.file.name} and its work preferences will be
                        removed from your profile.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep resume</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        className="text-red-700 dark:text-red-300"
                        onClick={() => removeResume(selected)}
                      >
                        Remove resume
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </CardHeader>
              <CardContent className="space-y-6">
                <Separator />
                <dl className="grid gap-5 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">
                      Country of residence
                    </dt>
                    <dd className="mt-1">{countryName(selected.country)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Work arrangements</dt>
                    <dd className="mt-1">
                      {selected.workArrangements
                        .map(
                          (value) =>
                            resumeWorkArrangements.find(
                              (option) => option.value === value
                            )?.label
                        )
                        .join(", ")}
                    </dd>
                  </div>
                </dl>
                <ResumeDocument
                  key={selected.id}
                  file={selected.file}
                  format={selected.format}
                />
              </CardContent>
            </Card>
          ) : null}
        </section>
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </main>
  )
}
