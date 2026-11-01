import { DateTime } from "effect"
import { toast } from "sonner"
import { stageLabels } from "../model/display"
import { inFolder } from "../model/folders"
import type { LabelColor, Triage } from "../model/types"
import type { TriageActions } from "../model/triage-controls"
import { triageChanges } from "./triage-changes"
import type { TriageChange } from "./triage-changes"
import type { TriageStore } from "./use-triage-store"
import type { TriageView } from "./use-triage-view"

const jobCount = (ids: Array<string>) =>
  ids.length === 1 ? "Job" : `${ids.length} jobs`

/**
 * Gmail-like triage behavior over the store and view: opening marks seen, changes offer undo,
 * and the open job auto-advances when a change moves it out of the folder.
 */
export function useTriageActions(store: TriageStore, view: TriageView) {
  const { resumeId, folder, jobList, visible, openEntry, openIndex, checked } =
    view

  const change = (jobIds: Array<string>, apply: TriageChange) =>
    store.changeTriage(resumeId, jobIds, apply)

  const open = (jobId: string | undefined) => {
    view.setOpenJobId(jobId)
    const entry = jobList.find((item) => item.job.id === jobId)
    if (jobId && entry && !entry.triage.seenAt)
      change([jobId], triageChanges.seen(true))
  }

  /** Applies a change; jobs leaving the folder are unchecked, and the open one advances. */
  const act = (
    jobIds: Array<string>,
    apply: TriageChange,
    message?: string
  ) => {
    const now = DateTime.nowUnsafe()
    const leaving = (triage: Triage) => !inFolder(apply(triage, now), folder)
    if (
      openEntry &&
      jobIds.includes(openEntry.job.id) &&
      leaving(openEntry.triage)
    ) {
      const remaining = visible.filter(
        (entry) =>
          entry.job.id === openEntry.job.id || !jobIds.includes(entry.job.id)
      )
      const index = remaining.findIndex(
        (entry) => entry.job.id === openEntry.job.id
      )
      const next =
        remaining.at(index + 1) ??
        (index > 0 ? remaining.at(index - 1) : undefined)
      open(next?.job.id)
    }
    const leavingIds = new Set(
      jobList
        .filter(
          (entry) => jobIds.includes(entry.job.id) && leaving(entry.triage)
        )
        .map((entry) => entry.job.id)
    )
    if ([...leavingIds].some((id) => checked.has(id)))
      view.setChecked(new Set([...checked].filter((id) => !leavingIds.has(id))))
    const receipt = store.changeTriage(
      resumeId,
      jobIds,
      apply,
      Boolean(message)
    )
    if (message)
      toast(message, {
        action: { label: "Undo", onClick: receipt.undo },
        onDismiss: receipt.forget,
        onAutoClose: receipt.forget,
      })
  }

  const actionsFor = (ids: Array<string>): TriageActions => ({
    setStage: (stage) =>
      act(
        ids,
        triageChanges.stage(stage),
        `${jobCount(ids)} moved to ${stage ? stageLabels[stage] : "Inbox"}`
      ),
    toggleLabel: (labelId, on) => {
      const name = store.labels.find((label) => label.id === labelId)?.name
      act(
        ids,
        triageChanges.label(labelId, on),
        `${on ? "Added" : "Removed"} “${name}”`
      )
    },
    setStarred: (starred) => act(ids, triageChanges.starred(starred)),
    setHidden: (hidden) =>
      act(
        ids,
        triageChanges.hidden(hidden),
        `${jobCount(ids)} ${hidden ? "hidden" : "restored"}`
      ),
    setSeen: (seen) => act(ids, triageChanges.seen(seen)),
  })

  /** Opens the next (1) or previous (-1) job; from none, the first or last. */
  const step = (delta: 1 | -1) => {
    const next =
      openIndex === -1
        ? delta === 1
          ? 0
          : visible.length - 1
        : openIndex + delta
    const entry = next >= 0 ? visible.at(next) : undefined
    if (entry) open(entry.job.id)
  }

  return {
    open,
    step,
    actionsFor,
    /** Actions over the checked jobs that are visible. */
    bulk: actionsFor(
      visible
        .filter((entry) => checked.has(entry.job.id))
        .map((entry) => entry.job.id)
    ),
    /** Actions over the open job, if any. */
    single: openEntry ? actionsFor([openEntry.job.id]) : undefined,
    toggleStar: (jobId: string) => {
      const entry = jobList.find((item) => item.job.id === jobId)
      if (entry) actionsFor([jobId]).setStarred(!entry.triage.starredAt)
    },
    toggleOpenChecked: () => {
      if (!openEntry) return
      const next = new Set(checked)
      if (next.has(openEntry.job.id)) next.delete(openEntry.job.id)
      else next.add(openEntry.job.id)
      view.setChecked(next)
    },
    /** Marks the open job unseen and returns to the list, like Gmail. */
    markOpenUnseen: () => {
      if (!openEntry) return
      change([openEntry.job.id], triageChanges.seen(false))
      view.setOpenJobId(undefined)
    },
    saveOpenNote: (note: string) => {
      if (openEntry) change([openEntry.job.id], triageChanges.note(note))
    },
    createLabel: (name: string, color: LabelColor) => {
      const label = store.createLabel(name, color)
      toast(`Label “${label.name}” created`)
    },
  }
}
