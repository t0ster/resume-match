import { useCallback, useState } from "react"
import type { Candidate, Fit, Job, Label, LabelColor } from "../model/types"
import type { FitChange } from "./fit-changes"
import { mockCandidates, mockFits, mockJobs, mockLabels } from "./mock-data"

/** Fits by `candidateId|jobId`, the table's primary key. */
type FitTable = Record<string, Fit | undefined>

export const fitKey = (candidateId: string, jobId: string) =>
  `${candidateId}|${jobId}`

const initialFits = (): FitTable =>
  Object.fromEntries(
    mockFits.map((fit) => [fitKey(fit.candidateId, fit.jobId), fit])
  )

export interface TriageRow {
  job: Job
  fit: Fit
}

/**
 * In-memory triage state for one user: candidates, jobs, labels and fits. Stands in for the
 * triage API; every change applies to fits of one candidate.
 */
export function useTriageStore() {
  const [fits, setFits] = useState(initialFits)
  const [labels, setLabels] = useState<Array<Label>>(mockLabels)
  const candidates: Array<Candidate> = mockCandidates
  const jobs: Array<Job> = mockJobs

  const rowsOf = useCallback(
    (candidateId: string): Array<TriageRow> =>
      jobs.flatMap((job) => {
        const fit = fits[fitKey(candidateId, job.id)]
        return fit ? [{ job, fit }] : []
      }),
    [fits, jobs]
  )

  /** Applies a change to the given jobs' fits; returns their previous values. */
  const change = useCallback(
    (candidateId: string, jobIds: Iterable<string>, apply: FitChange) => {
      const now = new Date().toISOString()
      const keys = [...jobIds].map((jobId) => fitKey(candidateId, jobId))
      const previous = keys.flatMap((key) => fits[key] ?? [])
      // Several changes may run in one event (e.g. auto-advance marks the next job seen).
      setFits((current) => {
        const next = { ...current }
        for (const key of keys) {
          const fit = next[key]
          if (fit) next[key] = apply(fit, now)
        }
        return next
      })
      return previous
    },
    [fits]
  )

  const restore = useCallback((previous: Array<Fit>) => {
    setFits((current) => {
      const next = { ...current }
      for (const fit of previous) next[fitKey(fit.candidateId, fit.jobId)] = fit
      return next
    })
  }, [])

  const createLabel = useCallback((name: string, color: LabelColor) => {
    const label: Label = { id: crypto.randomUUID(), name: name.trim(), color }
    setLabels((current) => [...current, label])
    return label
  }, [])

  return { candidates, labels, rowsOf, change, restore, createLabel }
}
