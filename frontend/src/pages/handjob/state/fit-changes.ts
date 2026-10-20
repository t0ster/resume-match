import type { Fit, Stage } from "../model/types"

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
