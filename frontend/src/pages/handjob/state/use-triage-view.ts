import { useState } from "react"
import { fitScore } from "../model/fit-summary"
import { inFolder } from "../model/folders"
import type { Folder } from "../model/folders"
import type { TriageRow, useTriageStore } from "./use-triage-store"

export type SortOrder = "newest" | "best-fit"

function matchesQuery({ job }: TriageRow, query: string) {
  const needle = query.trim().toLowerCase()
  return (
    !needle ||
    job.title.toLowerCase().includes(needle) ||
    job.company.toLowerCase().includes(needle)
  )
}

/**
 * What the user is looking at: candidate, folder, search, sort, checked jobs and the open job,
 * with the rows they select. Switching candidate or folder clears checks and closes the job.
 */
export function useTriageView(store: ReturnType<typeof useTriageStore>) {
  const [candidateId, setCandidateId] = useState(
    store.candidates.at(0)?.id ?? ""
  )
  const [folder, setFolder] = useState<Folder>({ kind: "inbox" })
  const [query, setQueryState] = useState("")
  const [sort, setSort] = useState<SortOrder>("newest")
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [openJobId, setOpenJobId] = useState<string>()

  const candidate = store.candidates.find((item) => item.id === candidateId)
  /** Every job of the candidate, whatever the folder. */
  const rows = store.rowsOf(candidateId)
  /** The current folder's jobs matching the search, in sort order. */
  const visible = rows
    .filter((row) => inFolder(row.fit, folder) && matchesQuery(row, query))
    .sort((a, b) =>
      sort === "best-fit"
        ? fitScore(b.job, b.fit) - fitScore(a.job, a.fit)
        : b.job.datePosted.localeCompare(a.job.datePosted)
    )
  /** The open job; may have left the folder (e.g. after undo). */
  const openRow = rows.find((row) => row.job.id === openJobId)
  const openIndex = visible.findIndex((row) => row.job.id === openJobId)

  const countOf = (target: Folder) => {
    const inTarget = rows.filter((row) => inFolder(row.fit, target))
    return {
      total: inTarget.length,
      unseen: inTarget.filter((row) => !row.fit.seenAt).length,
    }
  }

  const reset = () => {
    setChecked(new Set())
    setOpenJobId(undefined)
  }

  return {
    candidateId,
    candidate,
    folder,
    query,
    sort,
    checked,
    openJobId,
    rows,
    visible,
    openRow,
    openIndex,
    countOf,
    selectCandidate: (id: string) => {
      setCandidateId(id)
      reset()
    },
    selectFolder: (next: Folder) => {
      setFolder(next)
      reset()
    },
    setQuery: (next: string) => {
      setQueryState(next)
      setChecked(new Set())
    },
    setSort,
    setChecked,
    setOpenJobId,
  }
}

export type TriageView = ReturnType<typeof useTriageView>
