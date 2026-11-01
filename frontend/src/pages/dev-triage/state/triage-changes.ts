import { type DateTime, Equal } from "effect"
import type { Stage, Triage } from "../model/types"

/** A pure change to one triage, given the current time. */
export type TriageChange = (triage: Triage, now: DateTime.Utc) => Triage

export const triageChanges = {
  seen:
    (seen: boolean): TriageChange =>
    (triage, now) => ({
      ...triage,
      seenAt: seen ? (triage.seenAt ?? now) : null,
    }),
  stage:
    (stage: Stage | null): TriageChange =>
    (triage, now) =>
      triage.stage === stage
        ? triage
        : {
            ...triage,
            stage,
            stageChangedAt: now,
            appliedAt: stage === "applied" ? now : triage.appliedAt,
            seenAt: triage.seenAt ?? now,
          },
  starred:
    (starred: boolean): TriageChange =>
    (triage, now) => ({
      ...triage,
      starredAt: starred ? (triage.starredAt ?? now) : null,
    }),
  hidden:
    (hidden: boolean): TriageChange =>
    (triage, now) => ({
      ...triage,
      hiddenAt: hidden ? (triage.hiddenAt ?? now) : null,
      seenAt: triage.seenAt ?? now,
    }),
  label:
    (labelId: string, on: boolean): TriageChange =>
    (triage) => ({
      ...triage,
      labelIds: on
        ? triage.labelIds.includes(labelId)
          ? triage.labelIds
          : [...triage.labelIds, labelId]
        : triage.labelIds.filter((id) => id !== labelId),
    }),
  note:
    (note: string): TriageChange =>
    (triage) => ({ ...triage, note: note.trim() ? note : null }),
}

type ScalarField = Exclude<keyof Triage, "labelIds">

const scalarFields = [
  "seenAt",
  "stage",
  "stageChangedAt",
  "hiddenAt",
  "starredAt",
  "appliedAt",
  "note",
] as const satisfies ReadonlyArray<ScalarField>

function copyField<TField extends ScalarField>(
  to: Triage,
  from: Triage,
  field: TField
) {
  to[field] = from[field]
}

/**
 * The change that undoes `before` → `after` and nothing else: each field it changed returns to
 * its earlier value unless changed again since, and only the labels it added or removed revert.
 */
export function revertChange(before: Triage, after: Triage): TriageChange {
  const added = after.labelIds.filter((id) => !before.labelIds.includes(id))
  const removed = before.labelIds.filter((id) => !after.labelIds.includes(id))
  return (current) => {
    const next = { ...current }
    for (const field of scalarFields) {
      if (
        !Equal.equals(before[field], after[field]) &&
        Equal.equals(current[field], after[field])
      )
        copyField(next, before, field)
    }
    next.labelIds = [
      ...current.labelIds.filter((id) => !added.includes(id)),
      ...removed.filter((id) => !current.labelIds.includes(id)),
    ]
    return next
  }
}

/** Prevent an older undo from touching fields or label memberships changed by a later action. */
export function preserveLaterTriageChanges(
  revert: TriageChange,
  before: Triage,
  after: Triage
): TriageChange {
  const fields = scalarFields.filter(
    (field) => !Equal.equals(before[field], after[field])
  )
  const labels = new Set([
    ...before.labelIds.filter((id) => !after.labelIds.includes(id)),
    ...after.labelIds.filter((id) => !before.labelIds.includes(id)),
  ])
  return (current, now) => {
    const next = revert(current, now)
    for (const field of fields) copyField(next, current, field)
    next.labelIds = [
      ...next.labelIds.filter((id) => !labels.has(id)),
      ...current.labelIds.filter((id) => labels.has(id)),
    ]
    return next
  }
}
