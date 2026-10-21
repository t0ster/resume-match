import { useState } from "react"
import { useSuspenseQuery } from "@tanstack/react-query"
import { UserRound } from "lucide-react"
import { resumeBucketsQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import { AddResume } from "./ui/add-resume"
import { ResumeDetail } from "./ui/resume-detail"
import { ResumeList } from "./ui/resume-list"

type ProfileView = { kind: "add" } | { kind: "bucket"; id: string }

/** Profile page for the fixed development user; owns selection and announcements only. */
export function DevProfilePage() {
  const { data: buckets } = useSuspenseQuery(resumeBucketsQueryOptions)
  const [chosenView, setView] = useState<ProfileView>()
  const [announcement, setAnnouncement] = useState("")

  // Without a choice, or when the chosen bucket is gone, show the first one or the form.
  const selectedId =
    chosenView?.kind === "add"
      ? undefined
      : (
          buckets.find(
            (bucket) =>
              chosenView?.kind === "bucket" && bucket.id === chosenView.id
          ) ?? buckets.at(0)
        )?.id

  const selectedBucket = buckets.find((bucket) => bucket.id === selectedId)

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
          Add a resume for each kind of role you apply for, and tell us where
          and how you want to work.
        </p>
      </header>
      <div className="grid items-start gap-8 md:grid-cols-[260px_minmax(0,1fr)]">
        <ResumeList
          selectedId={selectedId}
          onSelect={(id) => setView({ kind: "bucket", id })}
          onAddRequest={() => setView({ kind: "add" })}
        />
        <section className="min-w-0">
          {selectedBucket ? (
            <ResumeDetail
              key={selectedId}
              bucketId={selectedBucket.id}
              resumeId={selectedBucket.original.id}
              title={selectedBucket.title}
              onRemoved={({ title }) => {
                setView(undefined)
                setAnnouncement(`${title} removed.`)
              }}
            />
          ) : (
            <AddResume
              onAdded={({ bucketId, title }) => {
                setView({ kind: "bucket", id: bucketId })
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
