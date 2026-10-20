import type { Fit, Job } from "./types"

export interface FitSummary {
  met: number
  notMet: number
  unknown: number
  total: number
  /** Required criterions that are not met. */
  requiredNotMet: number
}

export function summarizeFit(job: Job, fit: Fit): FitSummary | null {
  if (!fit.criterionMatches || !job.criteria) return null
  const importance = new Map(job.criteria.map((c) => [c.id, c.importance]))
  const summary: FitSummary = {
    met: 0,
    notMet: 0,
    unknown: 0,
    total: fit.criterionMatches.length,
    requiredNotMet: 0,
  }
  for (const match of fit.criterionMatches) {
    if (match.assessment === "met") summary.met++
    else if (match.assessment === "unknown") summary.unknown++
    else {
      summary.notMet++
      if (importance.get(match.criterionId) === "required")
        summary.requiredNotMet++
    }
  }
  return summary
}

/** Share of criterions met, 0–1; jobs without screening sort last. */
export function fitScore(job: Job, fit: Fit): number {
  const summary = summarizeFit(job, fit)
  return summary && summary.total ? summary.met / summary.total : -1
}
