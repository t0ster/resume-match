import type { Stage } from "./types"

/** Presentation choices for sorting a resume's job list. */
export type SortOrder = "newest" | "best-match"

/** Triage commands over a fixed set of jobs, shared by list and detail controls. */
export interface TriageActions {
  setStage: (stage: Stage | null) => void
  toggleLabel: (labelId: string, on: boolean) => void
  setStarred: (starred: boolean) => void
  setHidden: (hidden: boolean) => void
  setSeen: (seen: boolean) => void
}
