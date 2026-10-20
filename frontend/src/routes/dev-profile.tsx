import { useState } from "react"
import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { UserRound } from "lucide-react"
import { resumesQueryOptions } from "#features/profile/api/profile.queries"
import { AddResume } from "#widgets/add-resume/add-resume"
import { ResumeDetail } from "#widgets/resume-detail/resume-detail"
import { ResumeList } from "#widgets/resume-list/resume-list"

export const Route = createFileRoute("/dev-profile")({
  // Server-rendered HTML holds the resume list; the SSR Query integration hydrates it.
  loader: async ({ context }) => {
    await context.queryClient.query(resumesQueryOptions)
  },
  // The page shows one user's resumes.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: DevProfile,
  head: () => ({
    meta: [{ title: "Dev profile · Resume match" }],
  }),
})

type ProfileView = { kind: "add" } | { kind: "resume"; id: string }

/** Profile page for the fixed development user; owns selection and announcements only. */
function DevProfile() {
  const { data: resumes } = useSuspenseQuery(resumesQueryOptions)
  const [chosenView, setView] = useState<ProfileView>()
  const [announcement, setAnnouncement] = useState("")

  // Without a choice, or when the chosen resume is gone, show the first resume or the form.
  const selectedId =
    chosenView?.kind === "add"
      ? undefined
      : (
          resumes.find(
            (resume) =>
              chosenView?.kind === "resume" &&
              resume.metadata.id === chosenView.id
          ) ?? resumes.at(0)
        )?.metadata.id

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
        <ResumeList
          selectedId={selectedId}
          onSelect={(id) => setView({ kind: "resume", id })}
          onAddRequest={() => setView({ kind: "add" })}
        />
        <section className="min-w-0">
          {selectedId ? (
            <ResumeDetail
              key={selectedId}
              candidateId={selectedId}
              onRemoved={({ title }) => {
                setView(undefined)
                setAnnouncement(`${title} removed.`)
              }}
            />
          ) : (
            <AddResume
              onAdded={({ candidateId, title }) => {
                setView({ kind: "resume", id: candidateId })
                setAnnouncement(`${title} added.`)
              }}
            />
          )}
        </section>
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </main>
  )
}
