import { useState } from "react"
import { folderCount, inFolder } from "../model/folders"
import type { Folder } from "../model/folders"
import { bestCvRelevance, inScope } from "../model/resume-scope"
import type { ResumeScope } from "../model/resume-scope"
import type { JobListItem } from "../model/types"

/** Presentation choices for ordering the job list. */
export type SortOrder = "newest" | "best-match"

function matchesQuery(item: JobListItem, query: string) {
  const needle = query.trim().toLowerCase()
  return (
    !needle ||
    item.title.toLowerCase().includes(needle) ||
    item.company.toLowerCase().includes(needle)
  )
}

/**
 * Best match first: the highest CV relevance among in-scope resumes; items without one last; ties
 * keep the backend's newest-first order.
 */
function byBestMatch(scope: ResumeScope) {
  return (a: JobListItem, b: JobListItem) =>
    (bestCvRelevance(b, scope) ?? -1) - (bestCvRelevance(a, scope) ?? -1)
}

/**
 * Search and checked jobs over the job list in a resume scope, with the folder's visible items.
 * Mount once per scope so search and checks start clean; the open job is the caller's.
 */
export function useJobListView({
  jobList,
  scope,
  folder,
  sort,
  openJobId,
  setOpenJobId,
}: {
  jobList: ReadonlyArray<JobListItem>
  scope: ResumeScope
  folder: Folder
  sort: SortOrder
  openJobId: string | undefined
  setOpenJobId: (jobId: string | undefined) => void
}) {
  const [query, setQueryState] = useState("")
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())

  const scoped = jobList.filter((item) => inScope(item, scope))
  // The backend lists newest posting first; sorting is stable.
  const inView = scoped.filter(
    (item) => inFolder(item, folder) && matchesQuery(item, query)
  )
  const visible =
    sort === "best-match" ? inView.sort(byBestMatch(scope)) : inView
  /** The open item, even after it leaves the folder. */
  const openItem = scoped.find((item) => item.id === openJobId)
  const openIndex = visible.findIndex((item) => item.id === openJobId)

  return {
    query,
    checked,
    openJobId,
    visible,
    openItem,
    openIndex,
    /** Jobs in the scope, in any folder. */
    scoped,
    countOf: (target: Folder) => folderCount(scoped, target),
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
    toggleOpenChecked: () => {
      if (!openJobId) return
      const next = new Set(checked)
      if (!next.delete(openJobId)) next.add(openJobId)
      setChecked(next)
    },
  }
}

export type JobListView = ReturnType<typeof useJobListView>
