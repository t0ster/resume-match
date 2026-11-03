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
 * User-facing short and full names and help text for each row score, keyed by score. Experience
 * match is CV relevance, level match is seniority fit and posting quality is job professionalism;
 * keys keep the technical names, and the scoring rubrics live with the backend classifiers.
 */
export const rowScoreLabels = {
  cvRelevance: {
    short: "Experience",
    name: "Experience match",
    description:
      "AI rating of how closely your documented experience matches the role.",
  },
  seniorityFit: {
    short: "Level",
    name: "Level match",
    description:
      "AI rating of how closely your documented seniority matches the role. Both overqualification and underqualification lower it.",
  },
  jobProfessionalism: {
    short: "Posting",
    name: "Posting quality",
    description:
      "AI rating of how clearly the posting describes the work, requirements and context.",
  },
} satisfies Record<
  keyof RowScores,
  { short: string; name: string; description: string }
>

/** Row scores in display order. */
export const rowScoreOrder = [
  "cvRelevance",
  "seniorityFit",
  "jobProfessionalism",
] as const satisfies ReadonlyArray<keyof RowScores>

/** The row scores that have a result, in display order with their labels; absent results are left out. */
export function presentRowScores(scores: RowScores) {
  return rowScoreOrder.flatMap((key) => {
    const score = scores[key]
    return score === undefined ? [] : [{ key, ...rowScoreLabels[key], score }]
  })
}

/** A 0–1 score as a whole percentage, e.g. "82%". */
export const percentLabel = (score: number) => `${Math.round(score * 100)}%`
