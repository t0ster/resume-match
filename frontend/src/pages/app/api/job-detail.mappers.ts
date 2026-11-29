/** Joins backend evidence dictionaries into reading-pane rows; corrupt references are defects. */
import type { JobEntryDetail, ResumeMatch } from "@repo/backend/job-list/schema"
import { toJobScores, toResumeMatchItem } from "#pages/app/api/app.mappers.ts"
import type {
  CriterionResult,
  JobDetailFacts,
  MatchCounts,
  MatchDetail,
} from "#pages/app/model/types.ts"

/** The job read's reading-pane facts, independent of the inspected version. */
export function toJobDetailFacts(job: JobEntryDetail): JobDetailFacts {
  return {
    url: job.posting.url,
    lastFetchedAt: job.posting.lastFetchedAt,
    employmentType: job.posting.employmentType,
    candidateCountries: job.posting.candidateCountries,
    artifacts: job.artifacts,
    appliedResumeVersion: job.appliedResumeVersion,
    jobMarkdown: job.posting.markdown,
    scores: toJobScores(job.jobClassifiers),
    jobClassifierResults: job.jobClassifiers,
    versionMatches: job.versionMatches.map(toResumeMatchItem),
    criterionIds:
      job.structured?.criterions.map((criterion) => criterion.id) ?? null,
  }
}

/**
 * The inspected match, its counts computed from its own displayed criterion results, in the
 * structured job's criterion order; null match: no version inspected, or its match is gone.
 */
export function toMatchDetail(
  criterionIds: JobDetailFacts["criterionIds"],
  match: ResumeMatch | null
): MatchDetail {
  if (match === null)
    return {
      matchStatus: "none",
      asOf: null,
      counts: null,
      criteria: null,
    }
  if (match.assessmentStatus !== "ready") {
    if (match.asOf !== null || match.criterionAssessments !== null)
      throw new Error("Job detail has assessments on an unfinished match")
    return {
      matchStatus: match.assessmentStatus ?? "unassessed",
      asOf: null,
      counts: null,
      criteria: null,
    }
  }
  if (
    match.asOf === null ||
    match.criterionAssessments === null ||
    match.criterions === null
  )
    throw new Error("Job detail has an incomplete ready match")

  const assessments = new Map(
    match.criterionAssessments.map((assessment) => [
      assessment.criterionId,
      assessment,
    ])
  )
  if (assessments.size !== match.criterionAssessments.length)
    throw new Error("Job detail has duplicate criterion assessments")
  for (const id of assessments.keys()) {
    if (!Object.hasOwn(match.criterions, id))
      throw new Error("Job detail assessment references an unknown criterion")
  }
  // Structured-job order; assessment order (also job order) when the job has no structured job.
  const ids = criterionIds ?? [...assessments.keys()]
  if (
    new Set(ids).size !== ids.length ||
    ids.length !== Object.keys(match.criterions).length
  )
    throw new Error("Job detail has inconsistent structured job criterions")

  const criterions = match.criterions
  const criteria = ids.map((id): CriterionResult => {
    const criterion = Object.hasOwn(criterions, id) ? criterions[id] : undefined
    const assessment = assessments.get(id)
    if (!criterion || !assessment)
      throw new Error("Job detail is missing a criterion or assessment")
    return {
      id,
      description: criterion.description,
      importance: criterion.importance,
      assessment: assessment.assessment,
      reason: assessment.reason,
      followUpQuestion:
        assessment.assessment === "unknown"
          ? (assessment.followUpQuestion ?? null)
          : null,
      jobQuotes: criterion.evidenceIds.map((evidenceId) => {
        const evidence = Object.hasOwn(match.jobEvidence, evidenceId)
          ? match.jobEvidence[evidenceId]
          : undefined
        if (!evidence)
          throw new Error("Job detail criterion references a missing job quote")
        return evidence.quote
      }),
      resumeLines: assessment.resumeEvidenceIds.map((lineId) => ({
        id: lineId,
        text: Object.hasOwn(match.resumeEvidence, lineId)
          ? match.resumeEvidence[lineId].text
          : null,
      })),
    }
  })
  return {
    matchStatus: "ready",
    asOf: match.asOf,
    counts: {
      required: countCriterionResults(
        criteria.filter((criterion) => criterion.importance === "required")
      ),
      preferred: countCriterionResults(
        criteria.filter((criterion) => criterion.importance === "preferred")
      ),
    },
    criteria,
  }
}

function countCriterionResults(
  criteria: readonly CriterionResult[]
): MatchCounts {
  let met = 0
  let notMet = 0
  let unknown = 0
  let requiredNotMet = 0
  for (const criterion of criteria) {
    switch (criterion.assessment) {
      case "met":
        met++
        break
      case "unknown":
        unknown++
        break
      case "not_met":
        notMet++
        if (criterion.importance === "required") requiredNotMet++
        break
    }
  }
  const total = criteria.length
  return {
    met,
    notMet,
    unknown,
    total,
    requiredNotMet,
    score: total === 0 ? null : met / total,
  }
}
