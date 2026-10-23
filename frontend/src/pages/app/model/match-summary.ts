import type { JobListEntry } from "@repo/backend/api/client"
import type { MatchSummary } from "./types"

/** Criterion counts of one match across both importances. */
export interface MatchCounts {
  met: number
  notMet: number
  unknown: number
  /** All six counts summed. */
  total: number
  /** Required criterions that are not met. */
  requiredNotMet: number
}

export function matchCounts(summary: MatchSummary): MatchCounts {
  const { required, preferred } = summary
  const met = required.met + preferred.met
  const notMet = required.not_met + preferred.not_met
  const unknown = required.unknown + preferred.unknown
  return {
    met,
    notMet,
    unknown,
    total: met + notMet + unknown,
    requiredNotMet: required.not_met,
  }
}

/** What a job list entry can say about its match. */
export type MatchView =
  /** Never matched; the first match is running. */
  | { kind: "matching" }
  /** Never matched and nothing is running. */
  | { kind: "not-matched" }
  /** Matched against a job without criterions. */
  | { kind: "no-criteria"; rematching: boolean }
  | { kind: "counted"; counts: MatchCounts; rematching: boolean }

export function matchView({ match }: JobListEntry): MatchView {
  const processing = match.status === "processing"
  if (!match.summary) return { kind: processing ? "matching" : "not-matched" }
  const counts = matchCounts(match.summary)
  return counts.total === 0
    ? { kind: "no-criteria", rematching: processing }
    : { kind: "counted", counts, rematching: processing }
}

/** Share of criterions met, 0–1; null without a summary or criterions. */
export function matchScore({ match }: JobListEntry): number | null {
  if (!match.summary) return null
  const counts = matchCounts(match.summary)
  return counts.total === 0 ? null : counts.met / counts.total
}
