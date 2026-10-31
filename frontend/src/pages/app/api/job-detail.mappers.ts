/** Joins backend evidence dictionaries into reading-pane rows; corrupt references are defects. */
import type { GetJobOutput, Match } from "@repo/backend/handjob/schema"
import { toJobScores } from "#pages/app/api/app.mappers.ts"
import type {
  CriterionResult,
  JobDetail,
  JobDetailFacts,
  MatchCounts,
} from "#pages/app/model/types.ts"

/**
 * Builds a flat detail whose counts are computed from its own displayed criterion results; null
 * match: no resume inspected, or its match is gone.
 */
export function toJobDetail(job: GetJobOutput, match: Match | null): JobDetail {
  const aspects = job.jobClassifiers["job-professionalism-extended"]?.aspects
  const facts: JobDetailFacts = {
    url: job.url,
    lastFetchedAt: job.lastFetchedAt,
    employmentType: job.employmentType,
    candidateCountries: job.candidateCountries,
    note: job.note,
    jobMarkdown: job.markdown,
    scores: toJobScores(job.jobClassifiers),
    professionalismAspects: aspects
      ? {
          roleSpecificity: aspects.roleSpecificity.score,
          requirementAssessability: aspects.requirementAssessability.score,
          requirementPriority: aspects.requirementPriority.score,
          requirementRelevance: aspects.requirementRelevance.score,
          organizationalContext: aspects.organizationalContext.score,
          realisticExpectationDisclosure:
            aspects.realisticExpectationDisclosure.score,
          internalConsistency: aspects.internalConsistency.score,
        }
      : null,
  }
  if (match === null)
    return {
      ...facts,
      matchStatus: "none",
      asOf: null,
      counts: null,
      criteria: null,
    }
  if (match.status !== "ready") {
    if (match.asOf !== null || match.criterionAssessments !== null)
      throw new Error("Job detail has assessments on an unfinished match")
    return {
      ...facts,
      matchStatus: match.status,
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
  // getJob preserves array order even for numeric criterion IDs, which object keys reorder.
  const ids = job.structured
    ? job.structured.criterions.map((criterion) => criterion.id)
    : Object.keys(match.criterions)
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
    ...facts,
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
