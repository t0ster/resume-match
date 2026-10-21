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
 * What the user is looking at: resume bucket, folder, search, sort, checked jobs and the open
 * job, with the rows they select. Switching bucket or folder clears checks and closes the job.
 */
export function useTriageView(store: ReturnType<typeof useTriageStore>) {
  const [bucketId, setBucketId] = useState(store.buckets.at(0)?.id ?? "")
  const [folder, setFolder] = useState<Folder>({ kind: "inbox" })
  const [query, setQueryState] = useState("")
  const [sort, setSort] = useState<SortOrder>("newest")
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [openJobId, setOpenJobId] = useState<string>()

  const bucket = store.buckets.find((item) => item.id === bucketId)
  /** The resume whose jobs are shown: the bucket's original resume. */
  const resumeId = bucket?.original.id ?? ""
  /** Every job of the resume, whatever the folder. */
  const rows = store.rowsOf(resumeId)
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
    bucketId,
    bucket,
    resumeId,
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
    selectBucket: (id: string) => {
      setBucketId(id)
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
