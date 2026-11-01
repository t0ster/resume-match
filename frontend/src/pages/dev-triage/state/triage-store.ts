import type { DateTime } from "effect"
import type { JobListEntry } from "../model/types"
import { preserveLaterTriageChanges, revertChange } from "./triage-changes"
import type { TriageChange } from "./triage-changes"

type EntryTable = Record<string, JobListEntry | undefined>

/** In-memory entries and one-shot undo receipts; no React or notification dependencies. */
export interface TriageStoreState {
  entries: EntryTable
  undos: ReadonlyMap<string, ReadonlyMap<string, TriageChange>>
}

/** Commands capture their time and identity before entering the pure reducer. */
export type TriageStoreCommand =
  | {
      type: "change"
      id: string
      resumeId: string
      jobIds: Array<string>
      change: TriageChange
      now: DateTime.Utc
      undoable: boolean
    }
  | { type: "undo"; id: string; now: DateTime.Utc }
  | { type: "forget"; id: string }

const entryKey = (resumeId: string, jobId: string) => `${resumeId}|${jobId}`

/** Creates a store from a resume's job list entries, without retaining mutable input tables. */
export function createTriageStore(
  entries: Array<JobListEntry>
): TriageStoreState {
  return {
    entries: Object.fromEntries(
      entries.map((entry) => [entryKey(entry.resumeId, entry.job.id), entry])
    ),
    undos: new Map(),
  }
}

/** Captures undo from the same state it changes, including successive commands in one render. */
export function reduceTriageStore(
  state: TriageStoreState,
  command: TriageStoreCommand
): TriageStoreState {
  const undos = new Map(state.undos)
  if (command.type === "forget") {
    undos.delete(command.id)
    return { ...state, undos }
  }
  const entries = { ...state.entries }
  if (command.type === "undo") {
    for (const [key, revert] of undos.get(command.id) ?? []) {
      const entry = entries[key]
      if (entry)
        entries[key] = { ...entry, triage: revert(entry.triage, command.now) }
    }
    undos.delete(command.id)
  } else {
    const reverts = new Map<string, TriageChange>()
    for (const jobId of new Set(command.jobIds)) {
      const key = entryKey(command.resumeId, jobId)
      const entry = entries[key]
      if (!entry) continue
      const triage = command.change(entry.triage, command.now)
      for (const [id, receipt] of undos) {
        const revert = receipt.get(key)
        if (!revert) continue
        const updated = new Map(receipt)
        updated.set(
          key,
          preserveLaterTriageChanges(revert, entry.triage, triage)
        )
        undos.set(id, updated)
      }
      reverts.set(key, revertChange(entry.triage, triage))
      entries[key] = { ...entry, triage }
    }
    if (command.undoable) undos.set(command.id, reverts)
  }
  return { entries, undos }
}
