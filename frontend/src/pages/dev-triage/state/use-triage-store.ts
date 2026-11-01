import { DateTime } from "effect"
import { useReducer, useState } from "react"
import type {
  JobListEntry,
  Label,
  LabelColor,
  ResumeBucket,
} from "../model/types"
import type { TriageChange } from "./triage-changes"
import { createTriageStore, reduceTriageStore } from "./triage-store"

/** React state for supplied job lists; sample data is chosen by the page, not the store. */
export function useTriageStore(data: {
  entries: Array<JobListEntry>
  labels: Array<Label>
  buckets: Array<ResumeBucket>
}) {
  const [state, dispatch] = useReducer(
    reduceTriageStore,
    data.entries,
    createTriageStore
  )
  const [labels, setLabels] = useState(data.labels)
  return {
    buckets: data.buckets,
    labels,
    jobListOf: (resumeId: string) =>
      Object.values(state.entries).filter(
        (entry): entry is JobListEntry => entry?.resumeId === resumeId
      ),
    changeTriage: (
      resumeId: string,
      jobIds: Array<string>,
      change: TriageChange,
      undoable = false
    ) => {
      const id = crypto.randomUUID()
      dispatch({
        type: "change",
        id,
        resumeId,
        jobIds,
        change,
        undoable,
        now: DateTime.nowUnsafe(),
      })
      return {
        undo: () => dispatch({ type: "undo", id, now: DateTime.nowUnsafe() }),
        forget: () => dispatch({ type: "forget", id }),
      }
    },
    createLabel: (name: string, color: LabelColor) => {
      const label: Label = { id: crypto.randomUUID(), name: name.trim(), color }
      setLabels((current) => [...current, label])
      return label
    },
  }
}

/** Store interface consumed by navigation and action coordination, never by rendering. */
export type TriageStore = ReturnType<typeof useTriageStore>
