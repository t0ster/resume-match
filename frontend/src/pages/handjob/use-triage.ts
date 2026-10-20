import { useCallback, useState } from "react"
import { mockFits, mockJobs, mockLabels, mockResumes } from "./mock-data"
import type { Fit, Job, Label, LabelColor, Resume, Stage } from "./model"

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

/** A pure change to one fit, given the current time. */
export type FitChange = (fit: Fit, now: string) => Fit

export const fitChanges = {
  seen:
    (seen: boolean): FitChange =>
    (fit, now) => ({
      ...fit,
      seenAt: seen ? (fit.seenAt ?? now) : null,
    }),
  stage:
    (stage: Stage | null): FitChange =>
    (fit, now) =>
      fit.stage === stage
        ? fit
        : {
            ...fit,
            stage,
            stageChangedAt: now,
            appliedAt: stage === "applied" ? now : fit.appliedAt,
            seenAt: fit.seenAt ?? now,
          },
  starred:
    (starred: boolean): FitChange =>
    (fit, now) => ({
      ...fit,
      starredAt: starred ? (fit.starredAt ?? now) : null,
    }),
  hidden:
    (hidden: boolean): FitChange =>
    (fit, now) => ({
      ...fit,
      hiddenAt: hidden ? (fit.hiddenAt ?? now) : null,
      seenAt: fit.seenAt ?? now,
    }),
  label:
    (labelId: string, on: boolean): FitChange =>
    (fit) => ({
      ...fit,
      labelIds: on
        ? fit.labelIds.includes(labelId)
          ? fit.labelIds
          : [...fit.labelIds, labelId]
        : fit.labelIds.filter((id) => id !== labelId),
    }),
  note:
    (note: string): FitChange =>
    (fit) => ({ ...fit, note: note.trim() ? note : null }),
}

/**
 * In-memory triage state for one user: resumes, jobs, labels and fits. Stands in for the
 * triage API; every change applies to fits of one resume.
 */
export function useTriageStore() {
  const [fits, setFits] = useState(initialFits)
  const [labels, setLabels] = useState<Array<Label>>(mockLabels)
  const resumes: Array<Resume> = mockResumes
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

  return { resumes, labels, rowsOf, change, restore, createLabel }
}
