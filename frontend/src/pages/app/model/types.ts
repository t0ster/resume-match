/**
 * The page's own shapes, built by the server functions from backend contracts. Components never
 * see backend shapes; field types are taken from the contracts that own them.
 */
import type {
  Label,
  JobEntry,
  EntryMatch,
  JobEntryDetail,
  ResumeMatch,
  Stage,
} from "@repo/backend/job-list/schema"
import type { Resume } from "@repo/backend/profile/schema"

/** Saved label shape used by the main app; no membership writes implied. */
export type SavedLabel = Pick<Label, "id" | "name" | "color">

type JobListEntryJob = JobEntry["posting"]

/** One resume in the resume list; processing resumes have no matches yet. */
export type ResumePickerItem = Pick<
  Resume,
  "id" | "title" | "createdAt" | "status" | "versions"
>

/** One resume's match in a job row; resumes without a match have none. */
export interface ResumeMatchItem {
  resumeId: EntryMatch["resumeId"]
  /** The resume's best version, whose match this is. */
  resumeVersionId: EntryMatch["resumeVersionId"]
  match: MatchState
  scores: Pick<RowScores, "cvRelevance" | "seniorityFit">
  /** Raw match classifier results as returned (from `resume_version_jobs.classifier_results`), for debugging. */
  classifiers: EntryMatch["classifiers"]
}

/** One row of the job list: only what rows, folders, counts, scopes, sort and search use. */
export type JobListItem = {
  /** The job ID; it identifies the row, the check and the open job. */
  id: JobEntry["jobId"]
} & Pick<
  JobListEntryJob,
  "title" | "company" | "datePosted" | "salary" | "locationTypes" | "offline"
> & {
    /** One per resume with a match, oldest resume first; triage below is shared by all of them. */
    matches: ResumeMatchItem[]
    /** Null is untriaged (inbox). */
    stage: Stage | null
    /** Ever moved to Applied; kept when the stage moves on. */
    applied: boolean
    /** The resume version applied with; null when not recorded. It may since have been deleted. */
    appliedResumeVersionId: JobEntry["appliedResumeVersionId"]
    seen: boolean
    starred: boolean
    /** Out of the inbox, kept everywhere else; cleared by setting a stage. */
    archived: boolean
    trashed: boolean
    labelIds: JobEntry["labelIds"]
    /** Artifacts on the entry; the row shows a paperclip with the count when any. */
    artifactCount: JobEntry["artifactCount"]
  }

/** Jobs in a folder: all of them, and those not yet seen. */
export interface FolderCount {
  total: number
  unseen: number
}

/** A job list's counts; `folders` keyed by `encodeFolder`. */
export interface JobListCounts {
  folders: ReadonlyMap<string, FolderCount>
  /** Every listed job, in any folder. */
  all: number
  /** Jobs each resume scores, by resume ID. */
  resumes: ReadonlyMap<string, number>
  /** Every trashed job: what Empty trash deletes. */
  trashAll: number
  /** In-scope matches with a processing assessment. */
  processing: number
  /** Job and in-scope ready version pairs without a match yet. */
  pending: number
  /** In-scope matches missing match classifier results. */
  unclassified: number
}

/**
 * What the page can say about a match's criterion assessments. A ready match always has them;
 * unassessed, processing and failed ones never do.
 */
export type MatchState =
  /** No criterion assessments; none was requested. */
  | { kind: "unassessed" }
  /** No criterion assessments; matching is running. */
  | { kind: "matching" }
  /** No criterion assessments; matching ended without them. */
  | { kind: "failed" }
  | {
      kind: "matched"
      asOf: NonNullable<EntryMatch["asOf"]>
      counts: MatchCounts
    }

/** Criterion counts across both importances; a job without criterions has total 0. */
export interface MatchCounts {
  met: number
  notMet: number
  unknown: number
  /** All three counts summed. */
  total: number
  /** Required criterions that are not met. */
  requiredNotMet: number
  /** Share of criterions met, 0–1; null when total is 0. */
  score: number | null
}

/** Row classifier scores, 0–1; a missing key means no result, not a zero score. */
export type RowScores = Partial<
  Record<"cvRelevance" | "seniorityFit" | "jobProfessionalism", number>
>

export type JobSalary = NonNullable<JobListItem["salary"]>
export type LocationType = JobListItem["locationTypes"][number]

type MatchCriterion = NonNullable<
  ResumeMatch["criterions"]
>[CriterionAssessment["criterionId"]]
type CriterionAssessment = NonNullable<
  ResumeMatch["criterionAssessments"]
>[number]

/** One criterion with its assessment and joined evidence; unresolved resume lines remain visible. */
export type CriterionResult = Pick<
  MatchCriterion,
  "description" | "importance"
> &
  Pick<CriterionAssessment, "assessment" | "reason"> & {
    id: CriterionAssessment["criterionId"]
    followUpQuestion: NonNullable<
      CriterionAssessment["followUpQuestion"]
    > | null
    jobQuotes: ResumeMatch["jobEvidence"][string]["quote"][]
    resumeLines: {
      id: CriterionAssessment["resumeEvidenceIds"][number]
      text:
        | ResumeMatch["resumeEvidence"][CriterionAssessment["resumeEvidenceIds"][number]]["text"]
        | null
    }[]
  }

/** One artifact of the open job: a note, a message or a transcript. */
export type JobArtifact = JobEntryDetail["artifacts"][number]

/** Posting facts, artifacts and job classifier scores shown regardless of the match's state. */
export type JobDetailFacts = Pick<
  JobEntryDetail["posting"],
  "url" | "lastFetchedAt" | "employmentType" | "candidateCountries"
> & {
  /** Newest first, as `compareArtifacts` orders them. */
  artifacts: JobEntryDetail["artifacts"]
  /** Titles of the version applied with and its resume, also once deleted; null when not recorded. */
  appliedResumeVersion: JobEntryDetail["appliedResumeVersion"]
  jobMarkdown: JobEntryDetail["posting"]["markdown"]
  /** Job classifier scores; match classifier scores come from the inspected resume's list match. */
  scores: Pick<RowScores, "jobProfessionalism">
  /** Raw job classifier results as returned (from `jobs.classifier_results`), for debugging. */
  jobClassifierResults: JobEntryDetail["jobClassifiers"]
  /** Every version's match, oldest resume first, original first; the comparison table reads it. */
  versionMatches: ResumeMatchItem[]
  /** Criterion order of the structured job; null until extracted. */
  criterionIds: CriterionAssessment["criterionId"][] | null
}

/**
 * The inspected version's match as the reading pane shows it; its meter and criterion rows belong
 * to the match read, not the list's. "none": no version is inspected, or its match is gone.
 */
export type MatchDetail =
  | {
      matchStatus: "unassessed" | "processing" | "failed" | "none"
      asOf: null
      counts: null
      criteria: null
    }
  | {
      matchStatus: "ready"
      asOf: NonNullable<ResumeMatch["asOf"]>
      /** Counts per importance, each over its own criterions. */
      counts: Record<CriterionResult["importance"], MatchCounts>
      criteria: CriterionResult[]
    }

/** Flat reading-pane data: the job read's facts and the inspected version's match. */
export type JobDetail = JobDetailFacts & MatchDetail
