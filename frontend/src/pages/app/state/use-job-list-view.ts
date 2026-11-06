import { useEffect, useState } from "react"
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query"
import type { JobListSort } from "@repo/backend/job-list/schema"
import {
  jobActionMutationKey,
  jobQueryKey,
  jobQueryOptions,
  matchProcessingPollMs,
} from "#pages/app/api/app.queries.ts"
import { encodeFolder, inFolder } from "../model/folders"
import type { Folder } from "../model/folders"
import { inScope, scopeResumeId, scopedMatches } from "../model/resume-scope"
import type { ResumeScope } from "../model/resume-scope"
import type { FolderCount, JobListItem, ResumePickerItem } from "../model/types"
import { useJobList } from "./use-job-list"

/** Presentation choices for ordering the job list. */
export type SortOrder = JobListSort

/** Search waits for a typing pause: one read per pause, not per keystroke. */
const searchDebounceMs = 250

/**
 * The job list of a folder in a resume scope, with search, checked jobs and the open job. Mount
 * once per scope so search and checks start clean; the open job is the caller's.
 */
export function useJobListView({
  scope,
  resumes,
  folder,
  sort,
  openJobId,
  inspectedResumeId,
  setOpenJobId,
}: {
  scope: ResumeScope
  resumes: ReadonlyArray<ResumePickerItem>
  folder: Folder
  sort: SortOrder
  openJobId: string | undefined
  /** The open job's inspected resume; its detail shares the open job's read. */
  inspectedResumeId: string | undefined
  setOpenJobId: (jobId: string | undefined, push?: boolean) => void
}) {
  const [query, setQueryState] = useState("")
  const [settledQuery, setSettledQuery] = useState("")
  const [checked, setCheckedState] = useState<ReadonlySet<string>>(new Set())
  /**
   * Counts check and open-job changes from any source (e.g. Back) and every explicit selection,
   * even of the open job; not pruning by reads.
   */
  const [navigation, setNavigation] = useState({ openJobId, count: 0 })
  // Counted during render, so continuations see the change as soon as it renders.
  if (navigation.openJobId !== openJobId)
    setNavigation({ openJobId, count: navigation.count + 1 })
  const setChecked = (next: ReadonlySet<string>) => {
    setCheckedState(next)
    setNavigation((current) => ({ ...current, count: current.count + 1 }))
  }
  const navigate = (jobId: string | undefined, push?: boolean) => {
    setOpenJobId(jobId, push)
    setNavigation((current) => ({ ...current, count: current.count + 1 }))
  }
  useEffect(() => {
    const timer = setTimeout(
      () => setSettledQuery(query.trim()),
      searchDebounceMs
    )
    return () => clearTimeout(timer)
  }, [query])
  const list = useJobList({
    folder,
    sort,
    resumeId: scopeResumeId(scope),
    query: settledQuery,
  })
  const ready = list.kind === "ready" ? list : undefined
  // Rows that optimistically left the folder leave at once.
  const visible = visibleIn(ready?.rows ?? [], folder)
  // Checks never target jobs that are no longer shown, and never come back with them.
  const visibleIds = visible.map((item) => item.id).join()
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  // Only settled reads prune: a failed write's rollback brings its rows back still checked.
  const shown = ready !== undefined && !writing
  useEffect(() => {
    if (!shown) return
    const ids = new Set(visibleIds.split(","))
    setCheckedState((current) =>
      [...current].every((id) => ids.has(id))
        ? current
        : new Set([...current].filter((id) => ids.has(id)))
    )
  }, [visibleIds, shown])
  const loadedOpen = visible.find((item) => item.id === openJobId)
  const job = useQuery({
    ...jobQueryOptions(openJobId ?? "", inspectedResumeId),
    select: (read) => read?.item ?? null,
    enabled: openJobId !== undefined && !writing,
    refetchInterval: (read) => {
      const item = read.state.data?.item
      if (!item) return false
      const matches = scopedMatches(item, scope)
      if (matches.some(({ match }) => match.kind === "matching"))
        return matchProcessingPollMs
      // An unmatched open job advances missing → processing → ready while the list discovers.
      const missing = resumes.some(
        (resume) =>
          resume.status === "ready" &&
          (scope.kind === "all" || scopeResumeId(scope) === resume.id) &&
          !item.matches.some((match) => match.resumeId === resume.id)
      )
      return missing && ready?.discovering ? matchProcessingPollMs : false
    },
  })
  // Matching progressed: the open job's own read is refreshed too.
  const client = useQueryClient()
  const fingerprint = ready?.fingerprint
  useEffect(() => {
    if (openJobId !== undefined && fingerprint)
      void client.invalidateQueries({ queryKey: [...jobQueryKey, openJobId] })
  }, [fingerprint, openJobId, client])
  /**
   * The open item, even after it leaves the folder or when it is in no loaded page; its own read
   * once available, else its loaded row.
   */
  const openItem =
    openJobId === undefined
      ? undefined
      : job.data
        ? inScope(job.data, scope)
          ? job.data
          : undefined
        : ready?.rows.find((item) => item.id === openJobId)
  const openIndex = loadedOpen ? visible.indexOf(loadedOpen) : -1

  return {
    list,
    query,
    checked,
    navigation: navigation.count,
    openJobId,
    visible,
    openItem,
    openIndex,
    countOf: (target: Folder): FolderCount =>
      ready?.counts.folders.get(encodeFolder(target)) ?? {
        total: 0,
        unseen: 0,
      },
    /** Jobs with the resume's match in any folder; every job for undefined. */
    countOfResume: (resumeId: string | undefined) =>
      resumeId === undefined
        ? (ready?.counts.all ?? 0)
        : (ready?.counts.resumes.get(resumeId) ?? 0),
    setQuery: (next: string) => {
      setQueryState(next)
      setChecked(new Set())
    },
    setChecked,
    setOpenJobId: navigate,
    /** Clears checks and closes the job, e.g. when the folder changes. */
    reset: () => {
      setChecked(new Set())
      navigate(undefined)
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

/** Rows of a job list in a folder, as `visible` holds them. */
export function visibleIn(
  rows: ReadonlyArray<JobListItem>,
  folder: Folder
): JobListItem[] {
  return rows.filter((item) => inFolder(item, folder))
}
