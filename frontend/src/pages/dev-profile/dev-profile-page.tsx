import { useState } from "react"
import { useSuspenseQuery } from "@tanstack/react-query"
import { UserRound } from "lucide-react"
import { candidatesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import { AddCandidate } from "./ui/add-candidate"
import { CandidateDetail } from "./ui/candidate-detail"
import { CandidateList } from "./ui/candidate-list"

type ProfileView = { kind: "add" } | { kind: "candidate"; id: string }

/** Profile page for the fixed development user; owns selection and announcements only. */
export function DevProfilePage() {
  const { data: candidates } = useSuspenseQuery(candidatesQueryOptions)
  const [chosenView, setView] = useState<ProfileView>()
  const [announcement, setAnnouncement] = useState("")

  // Without a choice, or when the chosen candidate is gone, show the first one or the form.
  const selectedId =
    chosenView?.kind === "add"
      ? undefined
      : (
          candidates.find(
            (candidate) =>
              chosenView?.kind === "candidate" && candidate.id === chosenView.id
          ) ?? candidates.at(0)
        )?.id

  return (
    <main className="mx-auto min-h-svh max-w-6xl px-5 py-10 sm:px-10 sm:py-16">
      <header className="mb-10 space-y-4 border-b pb-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase">
          <UserRound className="size-4" aria-hidden="true" />
          Resume match / Profile
        </div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Your candidates
        </h1>
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">
          Add a candidate for each kind of role you apply for, with its resume
          and where and how you want to work.
        </p>
      </header>
      <div className="grid items-start gap-8 md:grid-cols-[260px_minmax(0,1fr)]">
        <CandidateList
          selectedId={selectedId}
          onSelect={(id) => setView({ kind: "candidate", id })}
          onAddRequest={() => setView({ kind: "add" })}
        />
        <section className="min-w-0">
          {selectedId ? (
            <CandidateDetail
              key={selectedId}
              candidateId={selectedId}
              onRemoved={({ title }) => {
                setView(undefined)
                setAnnouncement(`${title} removed.`)
              }}
            />
          ) : (
            <AddCandidate
              onAdded={({ candidateId, title }) => {
                setView({ kind: "candidate", id: candidateId })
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
