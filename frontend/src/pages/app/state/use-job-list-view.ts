import { useState } from "react"
import { folderCount, inFolder } from "../model/folders"
import type { Folder } from "../model/folders"
import type { JobListItem } from "../model/types"

/** Presentation choices for ordering a resume's job list. */
export type SortOrder = "newest" | "best-match"

function matchesQuery(item: JobListItem, query: string) {
  const needle = query.trim().toLowerCase()
  return (
    !needle ||
    item.title.toLowerCase().includes(needle) ||
    item.company.toLowerCase().includes(needle)
  )
}

/** Share of criterions met; null unless matched against criterions. */
function matchScore({ match }: JobListItem): number | null {
  return match.kind === "matched" ? match.counts.score : null
}

/** Best match first; items without a match score last; ties keep the backend's newest-first order. */
function byMatchScore(a: JobListItem, b: JobListItem) {
  return (matchScore(b) ?? -1) - (matchScore(a) ?? -1)
}

/**
 * Search, checked jobs and the open job over one resume's job list, with the folder's visible
 * items. Mount once per resume so switching resumes starts clean.
 */
export function useJobListView({
  jobList,
  folder,
  sort,
}: {
  jobList: ReadonlyArray<JobListItem>
  folder: Folder
  sort: SortOrder
}) {
  const [query, setQueryState] = useState("")
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [openJobId, setOpenJobId] = useState<string>()

  // The backend lists newest posting first; sorting is stable.
  const inView = jobList.filter(
    (item) => inFolder(item, folder) && matchesQuery(item, query)
  )
  const visible = sort === "best-match" ? inView.sort(byMatchScore) : inView
  /** The open item, even after it leaves the folder. */
  const openItem = jobList.find((item) => item.id === openJobId)
  const openIndex = visible.findIndex((item) => item.id === openJobId)

  /** Opens the next (1) or previous (-1) visible job; the first or last when none is open. */
  const step = (delta: 1 | -1) => {
    const next =
      openIndex === -1
        ? delta === 1
          ? 0
          : visible.length - 1
        : openIndex + delta
    const item = next >= 0 ? visible.at(next) : undefined
    if (item) setOpenJobId(item.id)
  }

  return {
    query,
    checked,
    openJobId,
    visible,
    openItem,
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
