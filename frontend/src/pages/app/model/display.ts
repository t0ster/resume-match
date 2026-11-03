/** Display names for contract values. */
import { stageSchema } from "@repo/backend/handjob/schema"
import type { Stage } from "@repo/backend/handjob/schema"
import type {
  JobDetailFacts,
  LocationType,
  ProfessionalismAspects,
  RowScores,
} from "./types"

/** Pipeline stages in board order. */
export const stages = stageSchema.literals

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

/** Employment types as presented in the reading pane. */
export const employmentTypeLabels: Record<
  NonNullable<JobDetailFacts["employmentType"]>,
  string
> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contractor: "Contract",
  temporary: "Temporary",
  intern: "Internship",
  volunteer: "Volunteer",
  per_diem: "Per diem",
  other: "Other",
}

/** Professionalism aspect names in reading-pane order. */
export const professionalismAspectLabels = {
  roleSpecificity: "Role specificity",
  requirementAssessability: "Requirement assessability",
  requirementPriority: "Requirement priority",
  requirementRelevance: "Requirement relevance",
  organizationalContext: "Organizational context",
  realisticExpectationDisclosure: "Realistic expectation disclosure",
  internalConsistency: "Internal consistency",
} satisfies Record<keyof ProfessionalismAspects, string>

/** Ordered professionalism scores without exposing backend classifier records to the pane. */
export function presentProfessionalismAspects(
  aspects: ProfessionalismAspects
): { label: string; score: number }[] {
  return Object.entries(professionalismAspectLabels).map(([key, label]) => ({
    label,
    // SAFETY: the exhaustive labels above have exactly the keys of ProfessionalismAspects.
    score: aspects[key as keyof ProfessionalismAspects],
  }))
}

/**
 * Row classifiers in display order, with a short and a full user-facing name. Experience match is
 * CV relevance, level match is seniority fit (closeness, not seniority) and posting quality is job
 * professionalism (how specific the posting is, not the employer); keys keep the technical names.
 */
export const rowClassifiers = [
  { key: "cvRelevance", short: "Experience", name: "Experience match" },
  { key: "seniorityFit", short: "Level", name: "Level match" },
  { key: "jobProfessionalism", short: "Posting", name: "Posting quality" },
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
