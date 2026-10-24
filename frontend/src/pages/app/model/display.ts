/** Display names for contract values. */
import { stageSchema } from "@repo/backend/handjob/schema"
import type { Stage } from "@repo/backend/api/client"
import type { LocationType, RowScores } from "./types"

/** Pipeline stages in board order. */
export const stages = stageSchema.options

export const stageLabels: Record<Stage, string> = {
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  accepted: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
}

export const locationTypeLabels: Record<LocationType, string> = {
  telecommute: "Remote",
  onsite: "Office",
  hybrid: "Hybrid",
}

/** Row classifiers in display order, with a short and a full name. */
export const rowClassifiers = [
  { key: "cvRelevance", short: "CV", name: "CV relevance" },
  { key: "seniorityFit", short: "Seniority", name: "Seniority fit" },
  { key: "jobProfessionalism", short: "Prof.", name: "Job professionalism" },
] as const satisfies ReadonlyArray<{
  key: keyof RowScores
  short: string
  name: string
}>

/** The row classifiers that have a result, with their scores; absent results are left out. */
export function presentRowScores(scores: RowScores) {
  return rowClassifiers.flatMap((classifier) => {
    const score = scores[classifier.key]
    return score === undefined ? [] : [{ ...classifier, score }]
  })
}

/** A 0–1 score as a whole percentage, e.g. "82%". */
export const percentLabel = (score: number) => `${Math.round(score * 100)}%`
