import { DateTime } from "effect"
import { useState } from "react"
import { matchScore } from "../model/match-summary"
import { folderCount, inFolder } from "../model/folders"
import type { Folder } from "../model/folders"
import type { JobListEntry } from "../model/types"
import type { TriageStore } from "./use-triage-store"
import type { SortOrder } from "../model/triage-controls"

function matchesQuery({ job }: JobListEntry, query: string) {
  const needle = query.trim().toLowerCase()
  return (
    !needle ||
    job.title.toLowerCase().includes(needle) ||
    job.company.toLowerCase().includes(needle)
  )
}

/**
 * What the user is looking at: resume bucket, folder, search, sort, checked jobs and the open
 * job, with the entries they select. Switching bucket or folder clears checks and closes the job.
 */
export function useTriageView(store: TriageStore) {
  const [bucketId, setBucketId] = useState(store.buckets.at(0)?.id ?? "")
  const [folder, setFolder] = useState<Folder>({ kind: "inbox" })
  const [query, setQueryState] = useState("")
  const [sort, setSort] = useState<SortOrder>("newest")
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [openJobId, setOpenJobId] = useState<string>()

  const bucket = store.buckets.find((item) => item.id === bucketId)
  /** The resume whose job list is shown: the bucket's original resume. */
  const resumeId = bucket?.original.id ?? ""
  /** The resume's whole job list, whatever the folder. */
  const jobList = store.jobListOf(resumeId)
  /** The current folder's entries matching the search, in sort order. */
  const visible = jobList
    .filter(
      (entry) => inFolder(entry.triage, folder) && matchesQuery(entry, query)
    )
    .sort((a, b) =>
      sort === "best-match"
        ? matchScore(b) - matchScore(a)
        : DateTime.Order(b.job.datePosted, a.job.datePosted)
    )
  /** The open entry; may have left the folder (e.g. after undo). */
  const openEntry = jobList.find((entry) => entry.job.id === openJobId)
  const openIndex = visible.findIndex((entry) => entry.job.id === openJobId)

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
    jobList,
    visible,
    openEntry,
    openIndex,
    countOf: (target: Folder) => folderCount(jobList, target),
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
