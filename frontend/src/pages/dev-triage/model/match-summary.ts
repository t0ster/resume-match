import type { JobListEntry } from "./types"

/** Criterion assessment counts of one match. */
export interface MatchSummary {
  met: number
  notMet: number
  unknown: number
  total: number
  /** Required criterions that are not met. */
  requiredNotMet: number
}

/** Null until the job's criterions are extracted and the match has criterion assessments. */
export function summarizeMatch({
  job,
  match,
}: JobListEntry): MatchSummary | null {
  if (!match.criterionAssessments || !job.structured) return null
  const importance = new Map(
    job.structured.criterions.map((c) => [c.id, c.importance])
  )
  const summary: MatchSummary = {
    met: 0,
    notMet: 0,
    unknown: 0,
    total: match.criterionAssessments.length,
    requiredNotMet: 0,
  }
  for (const item of match.criterionAssessments) {
    if (item.assessment === "met") summary.met++
    else if (item.assessment === "unknown") summary.unknown++
    else {
      summary.notMet++
      if (importance.get(item.criterionId) === "required")
        summary.requiredNotMet++
    }
  }
  return summary
}

/** Share of criterions met, 0–1; unmatched jobs sort last. */
export function matchScore(entry: JobListEntry): number {
  const summary = summarizeMatch(entry)
  return summary && summary.total ? summary.met / summary.total : -1
}
