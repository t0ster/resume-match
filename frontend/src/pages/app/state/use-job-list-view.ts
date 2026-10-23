import { useState } from "react"
import type { JobListEntry } from "@repo/backend/api/client"
import { folderCount, inFolder } from "../model/folders"
import type { Folder } from "../model/folders"
import { matchScore } from "../model/match-summary"

/** Presentation choices for ordering a resume's job list. */
export type SortOrder = "newest" | "best-match"

function matchesQuery({ job }: JobListEntry, query: string) {
  const needle = query.trim().toLowerCase()
  return (
    !needle ||
    job.title.toLowerCase().includes(needle) ||
    job.company.toLowerCase().includes(needle)
  )
}

/** Best match first; entries without a match score last; ties keep the backend's newest-first order. */
function byMatchScore(a: JobListEntry, b: JobListEntry) {
  return (matchScore(b) ?? -1) - (matchScore(a) ?? -1)
}

/**
 * Search, checked jobs and the open job over one resume's job list, with the folder's visible
 * entries. Mount once per resume so switching resumes starts clean.
 */
export function useJobListView({
  jobList,
  folder,
  sort,
}: {
  jobList: ReadonlyArray<JobListEntry>
  folder: Folder
  sort: SortOrder
}) {
  const [query, setQueryState] = useState("")
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [openJobId, setOpenJobId] = useState<string>()

  // The backend lists newest posting first; sorting is stable.
  const inView = jobList.filter(
    (entry) => inFolder(entry, folder) && matchesQuery(entry, query)
  )
  const visible = sort === "best-match" ? inView.sort(byMatchScore) : inView
  /** The open entry, even after it leaves the folder. */
  const openEntry = jobList.find((entry) => entry.job.id === openJobId)
  const openIndex = visible.findIndex((entry) => entry.job.id === openJobId)

  /** Opens the next (1) or previous (-1) visible job; the first or last when none is open. */
  const step = (delta: 1 | -1) => {
    const next =
      openIndex === -1
        ? delta === 1
          ? 0
          : visible.length - 1
        : openIndex + delta
    const entry = next >= 0 ? visible.at(next) : undefined
    if (entry) setOpenJobId(entry.job.id)
  }

  return {
    query,
    checked,
    openJobId,
    visible,
    openEntry,
    openIndex,
    countOf: (target: Folder) => folderCount(jobList, target),
    setQuery: (next: string) => {
      setQueryState(next)
      setChecked(new Set())
    },
    setChecked,
    setOpenJobId,
    /** Clears checks and closes the job, e.g. when the folder changes. */
    reset: () => {
      setChecked(new Set())
      setOpenJobId(undefined)
    },
    step,
    toggleOpenChecked: () => {
      if (!openJobId) return
      const next = new Set(checked)
      if (!next.delete(openJobId)) next.add(openJobId)
      setChecked(next)
    },
  }
}

export type JobListView = ReturnType<typeof useJobListView>
