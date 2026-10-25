import { useState } from "react"
import { useSuspenseQuery } from "@tanstack/react-query"
import { UserRound } from "lucide-react"
import { resumesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import { AddResume } from "./ui/add-resume"
import { ProfilePreferences } from "./ui/profile-preferences"
import { ResumeDetail } from "./ui/resume-detail"
import { ResumeList } from "./ui/resume-list"

type ProfileView = { kind: "add" } | { kind: "resume"; id: string }

/** Profile page for the fixed development user; owns selection and announcements only. */
export function DevProfilePage() {
  const { data: resumes } = useSuspenseQuery(resumesQueryOptions)
  const [chosenView, setView] = useState<ProfileView>()
  const [announcement, setAnnouncement] = useState("")

  // Without a choice, or when the chosen resume is gone, show the first one or the form.
  const selectedId =
    chosenView?.kind === "add"
      ? undefined
      : (
          resumes.find(
            (resume) =>
              chosenView?.kind === "resume" && resume.id === chosenView.id
          ) ?? resumes.at(0)
        )?.id

  const selectedResume = resumes.find((resume) => resume.id === selectedId)

  return (
    <main className="mx-auto min-h-svh max-w-6xl px-5 py-10 sm:px-10 sm:py-16">
      <header className="mb-10 space-y-4 border-b pb-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase">
          <UserRound className="size-4" aria-hidden="true" />
          Resume match / Profile
        </div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Your profile
        </h1>
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">
          Tell us where and how you want to work, and add a resume for each kind
          of role you apply for.
        </p>
      </header>
      <div className="mb-10">
        <ProfilePreferences />
      </div>
      <div className="grid items-start gap-8 md:grid-cols-[260px_minmax(0,1fr)]">
        <ResumeList
          selectedId={selectedId}
          onSelect={(id) => setView({ kind: "resume", id })}
          onAddRequest={() => setView({ kind: "add" })}
        />
        <section className="min-w-0">
          {selectedResume ? (
            <ResumeDetail
              key={selectedId}
              resumeId={selectedResume.id}
              onRemoved={({ title }) => {
                setView(undefined)
                setAnnouncement(`${title} removed.`)
              }}
            />
          ) : (
            <AddResume
              onAdded={({ resumeId, title }) => {
                setView({ kind: "resume", id: resumeId })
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
