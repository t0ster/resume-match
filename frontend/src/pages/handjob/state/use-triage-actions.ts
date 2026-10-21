import { toast } from "sonner"
import { stageLabels } from "../model/display"
import { inFolder } from "../model/folders"
import type { Fit, LabelColor, Stage } from "../model/types"
import { fitChanges } from "./fit-changes"
import type { FitChange } from "./fit-changes"
import type { useTriageStore } from "./use-triage-store"
import type { TriageView } from "./use-triage-view"

/** Triage actions over a fixed set of jobs: the checked ones or the open one. */
export interface FitActions {
  setStage: (stage: Stage | null) => void
  toggleLabel: (labelId: string, on: boolean) => void
  setStarred: (starred: boolean) => void
  setHidden: (hidden: boolean) => void
  setSeen: (seen: boolean) => void
}

const jobCount = (ids: Array<string>) =>
  ids.length === 1 ? "Job" : `${ids.length} jobs`

/**
 * Gmail-like triage behavior over the store and view: opening marks seen, changes offer undo,
 * and the open job auto-advances when a change moves it out of the folder.
 */
export function useTriageActions(
  store: ReturnType<typeof useTriageStore>,
  view: TriageView
) {
  const { candidateId, folder, rows, visible, openRow, openIndex, checked } =
    view

  const open = (jobId: string | undefined) => {
    view.setOpenJobId(jobId)
    const row = rows.find((item) => item.job.id === jobId)
    if (jobId && row && !row.fit.seenAt)
      store.change(candidateId, [jobId], fitChanges.seen(true))
  }

  /** Applies a change; jobs leaving the folder are unchecked, and the open one advances. */
  const act = (jobIds: Array<string>, apply: FitChange, message?: string) => {
    const now = new Date().toISOString()
    const leaving = (fit: Fit) => !inFolder(apply(fit, now), folder)
    if (openRow && jobIds.includes(openRow.job.id) && leaving(openRow.fit)) {
      const remaining = visible.filter(
        (row) => row.job.id === openRow.job.id || !jobIds.includes(row.job.id)
      )
      const index = remaining.findIndex((row) => row.job.id === openRow.job.id)
      const next =
        remaining.at(index + 1) ??
        (index > 0 ? remaining.at(index - 1) : undefined)
      open(next?.job.id)
    }
    const leavingIds = new Set(
      rows
        .filter((row) => jobIds.includes(row.job.id) && leaving(row.fit))
        .map((row) => row.job.id)
    )
    if ([...leavingIds].some((id) => checked.has(id)))
      view.setChecked(new Set([...checked].filter((id) => !leavingIds.has(id))))
    const previous = store.change(candidateId, jobIds, apply)
    if (message)
      toast(message, {
        action: { label: "Undo", onClick: () => store.restore(previous) },
      })
  }

  const actionsFor = (ids: Array<string>): FitActions => ({
    setStage: (stage) =>
      act(
        ids,
        fitChanges.stage(stage),
        `${jobCount(ids)} moved to ${stage ? stageLabels[stage] : "Inbox"}`
      ),
    toggleLabel: (labelId, on) => {
      const name = store.labels.find((label) => label.id === labelId)?.name
      act(
        ids,
        fitChanges.label(labelId, on),
        `${on ? "Added" : "Removed"} “${name}”`
      )
    },
    setStarred: (starred) => act(ids, fitChanges.starred(starred)),
    setHidden: (hidden) =>
      act(
        ids,
        fitChanges.hidden(hidden),
        `${jobCount(ids)} ${hidden ? "hidden" : "restored"}`
      ),
    setSeen: (seen) => act(ids, fitChanges.seen(seen)),
  })

  /** Opens the next (1) or previous (-1) job; from none, the first or last. */
  const step = (delta: 1 | -1) => {
    const next =
      openIndex === -1
        ? delta === 1
          ? 0
          : visible.length - 1
        : openIndex + delta
    const row = next >= 0 ? visible.at(next) : undefined
    if (row) open(row.job.id)
  }

  return {
    open,
    step,
    actionsFor,
    /** Actions over the checked jobs that are visible. */
    bulk: actionsFor(
      visible.filter((row) => checked.has(row.job.id)).map((row) => row.job.id)
    ),
    /** Actions over the open job, if any. */
    single: openRow ? actionsFor([openRow.job.id]) : undefined,
    toggleStar: (jobId: string) => {
      const row = rows.find((item) => item.job.id === jobId)
      if (row) actionsFor([jobId]).setStarred(!row.fit.starredAt)
    },
    toggleOpenChecked: () => {
      if (!openRow) return
      const next = new Set(checked)
      if (next.has(openRow.job.id)) next.delete(openRow.job.id)
      else next.add(openRow.job.id)
      view.setChecked(next)
    },
    /** Marks the open job unseen and returns to the list, like Gmail. */
    markOpenUnseen: () => {
      if (!openRow) return
      store.change(candidateId, [openRow.job.id], fitChanges.seen(false))
      view.setOpenJobId(undefined)
    },
    saveOpenNote: (note: string) => {
      if (openRow)
        store.change(candidateId, [openRow.job.id], fitChanges.note(note))
    },
    createLabel: (name: string, color: LabelColor) => {
      const label = store.createLabel(name, color)
      toast(`Label “${label.name}” created`)
    },
  }
}
