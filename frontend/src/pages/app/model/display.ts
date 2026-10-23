/** Display names for contract values. */
import { stageSchema } from "@repo/backend/handjob/schema"
import type { Stage } from "@repo/backend/api/client"
import type {
  ClassifierResults,
  EmploymentType,
  LocationType,
  ProfessionalismAspect,
} from "./types"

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

export const employmentTypeLabels: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contractor: "Contract",
  temporary: "Temporary",
  intern: "Internship",
  volunteer: "Volunteer",
  per_diem: "Per diem",
  other: "Other",
}

export const locationTypeLabels: Record<LocationType, string> = {
  telecommute: "Remote",
  onsite: "Office",
  hybrid: "Hybrid",
}

/** Classifiers shown on job rows, with a short and a full name. */
export const rowClassifiers = [
  { id: "cv-relevance", short: "CV", name: "CV relevance" },
  { id: "seniority-fit", short: "Seniority", name: "Seniority fit" },
  { id: "job-professionalism", short: "Prof.", name: "Job professionalism" },
] as const satisfies ReadonlyArray<{
  id: keyof ClassifierResults
  short: string
  name: string
}>

/** The row classifiers that have a result, with their scores; absent results are left out. */
export function presentRowClassifiers(classifiers: ClassifierResults) {
  return rowClassifiers.flatMap((classifier) => {
    const result = classifiers[classifier.id]
    return result ? [{ ...classifier, score: result.score }] : []
  })
}

export const professionalismAspectLabels: Record<
  ProfessionalismAspect,
  string
> = {
  roleSpecificity: "Role specificity",
  requirementAssessability: "Requirement assessability",
  requirementPriority: "Requirement priority",
  requirementRelevance: "Requirement relevance",
  organizationalContext: "Organizational context",
  realisticExpectationDisclosure: "Realistic expectation disclosure",
  internalConsistency: "Internal consistency",
}

/** Professionalism aspects in display order; the label record keeps the list exhaustive. */
export const professionalismAspects = Object.keys(
  professionalismAspectLabels
) as Array<ProfessionalismAspect>

/** A 0–1 score as a whole percentage, e.g. "82%". */
export const percentLabel = (score: number) => `${Math.round(score * 100)}%`
