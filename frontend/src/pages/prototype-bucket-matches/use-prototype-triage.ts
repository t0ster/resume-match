import { DateTime } from "effect"
import { useState } from "react"
import { folderCount, inFolder } from "../dev-triage/model/folders"
import { sampleLabels } from "../dev-triage/state/sample-data"
import { useTriageStore } from "../dev-triage/state/use-triage-store"
import { useTriageActions } from "../dev-triage/state/use-triage-actions"
import type { Folder } from "../dev-triage/model/folders"
import type { JobListEntry, Match } from "../dev-triage/model/types"
import type { SortOrder } from "../dev-triage/model/triage-controls"
import type { TriageStore } from "../dev-triage/state/use-triage-store"
import type { TriageView } from "../dev-triage/state/use-triage-view"
import {
  prototypeJobs,
  prototypeResumes,
  prototypeBestResumeEvaluation,
} from "./resume-matches-prototype-data"
import type {
  PrototypeResume,
  PrototypeResumeVersion,
} from "./resume-matches-prototype-data"

// The legacy store calls its list owner resumeId; one fixed key adapts it to user-wide triage.
const sharedListId = "prototype:user"
const emptyMatch: Match = {
  status: "processing",
  asOf: null,
  criterionAssessments: null,
}
const initialEntries: Array<JobListEntry> = prototypeJobs.map((job) => ({
  resumeId: sharedListId,
  job,
  match: emptyMatch,
  triage: {
    seenAt: null,
    stage:
      job.id === "northstar"
        ? "applied"
        : job.id === "pixelworks"
          ? "interviewing"
          : null,
    stageChangedAt:
      job.id === "fans-api"
        ? null
        : DateTime.makeUnsafe("2026-10-24T08:00:00Z"),
    hiddenAt: null,
    starredAt:
      job.id === "northstar"
        ? DateTime.makeUnsafe("2026-10-24T08:00:00Z")
        : null,
    appliedAt:
      job.id === "fans-api"
        ? null
        : DateTime.makeUnsafe("2026-10-24T08:00:00Z"),
    note:
      job.id === "northstar"
        ? "Recruiter call next week. Ask about the team's on-call rotation."
        : null,
    labelIds:
      job.id === "northstar"
        ? ["label-salary"]
        : job.id === "pixelworks"
          ? ["label-referral"]
          : [],
  },
}))

type ResumeId = PrototypeResume["id"]
interface PrototypeTriage {
  store: TriageStore
  view: TriageView
  actions: ReturnType<typeof useTriageActions>
  resume: PrototypeResume
  version: PrototypeResumeVersion
  viewResumeId: ResumeId | null
  scoreResumes: ReadonlyArray<PrototypeResume>
  selectResume: (resume: PrototypeResume) => void
  selectVersion: (version: PrototypeResumeVersion) => void
  selectView: (resumeId: ResumeId | null) => void
  countForResume: (resumeId: ResumeId | null) => number
}

/** Shared job triage with independent resume views and version comparison; no persistence. */
export function usePrototypeTriage(): PrototypeTriage {
  const initialBest = prototypeBestResumeEvaluation(
    "fans-api",
    prototypeResumes
  )
  const [resume, setResume] = useState<PrototypeResume>(
    initialBest.status === "ready" ? initialBest.resume : prototypeResumes[0]
  )
  const [versionId, setVersionId] = useState(
    initialBest.status === "ready"
      ? initialBest.version.id
      : resume.versions[0].id
  )
  const [viewResumeId, setViewResumeId] = useState<ResumeId | null>(null)
  const scoreResumes =
    viewResumeId === null
      ? prototypeResumes
      : prototypeResumes.filter((item) => item.id === viewResumeId)
  const [folder, setFolder] = useState<Folder>({ kind: "all" })
  const [query, setQueryState] = useState("")
  const [sort, setSort] = useState<SortOrder>("newest")
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [openJobId, setOpenJobId] = useState<string | undefined>("fans-api")
  const version =
    resume.versions.find((item) => item.id === versionId) ?? resume.versions[0]
  const rawStore = useTriageStore({
    entries: initialEntries,
    labels: sampleLabels,
    buckets: [],
  })
  // Keep the controls, but opening or triaging a job must never mark it read.
  const store: TriageStore = {
    ...rawStore,
    changeTriage: (resumeId, jobIds, change, undoable) =>
      rawStore.changeTriage(
        resumeId,
        jobIds,
        (triage, now) => ({ ...change(triage, now), seenAt: null }),
        undoable
      ),
  }
  const allEntries = store.jobListOf(sharedListId).map((entry) => {
    const evaluation = prototypeBestResumeEvaluation(entry.job.id, scoreResumes)
    return {
      ...entry,
      match: evaluation.status === "ready" ? evaluation.match : emptyMatch,
      matchScore: evaluation.status === "ready" ? evaluation.matchScore : -1,
    }
  })
  const inResumeView = (entry: JobListEntry, id: ResumeId | null) =>
    id === null ||
    prototypeJobs.some(
      (job) => job.id === entry.job.id && job.resumeIds.includes(id)
    )
  const jobList = allEntries.filter((entry) =>
    inResumeView(entry, viewResumeId)
  )
  const needle = query.trim().toLowerCase()
  const visible = jobList
    .filter(
      (entry) =>
        inFolder(entry.triage, folder) &&
        `${entry.job.company} ${entry.job.title}`.toLowerCase().includes(needle)
    )
    .sort((a, b) =>
      sort === "best-match"
        ? b.matchScore - a.matchScore
        : DateTime.Order(b.job.datePosted, a.job.datePosted)
    )
  const openEntry = jobList.find((entry) => entry.job.id === openJobId)
  const openIndex = visible.findIndex((entry) => entry.job.id === openJobId)

  function selectResume(next: PrototypeResume) {
    setResume(next)
    setVersionId(next.versions[0].id)
  }
  function selectView(id: ResumeId | null) {
    setViewResumeId(id)
    setChecked(new Set())
    const nextResume = prototypeResumes.find((item) => item.id === id)
    if (nextResume) selectResume(nextResume)
    const best =
      openJobId &&
      prototypeBestResumeEvaluation(
        openJobId,
        nextResume ? [nextResume] : prototypeResumes
      )
    if (best && best.status === "ready") {
      setResume(best.resume)
      setVersionId(best.version.id)
    }
    if (openEntry && !inResumeView(openEntry, id)) setOpenJobId(undefined)
  }

  // Keep legacy names confined to this adapter; mutations always target the shared user list.
  const view: TriageView = {
    bucketId: resume.id,
    bucket: { id: resume.id, title: resume.title, original: version },
    resumeId: sharedListId,
    folder,
    query,
    sort,
    checked,
    openJobId,
    jobList,
    visible,
    openEntry,
    openIndex,
    countOf: (target) => folderCount(jobList, target),
    selectBucket: (id) => {
      const next = prototypeResumes.find((item) => item.id === id)
      if (next) selectResume(next)
    },
    selectFolder: (next) => {
      setFolder(next)
      setChecked(new Set())
      setOpenJobId(undefined)
    },
    setQuery: (next) => {
      setQueryState(next)
      setChecked(new Set())
    },
    setSort,
    setChecked,
    setOpenJobId: (id) => {
      const nextId = typeof id === "function" ? id(openJobId) : id
      setOpenJobId(nextId)
      const best = nextId && prototypeBestResumeEvaluation(nextId, scoreResumes)
      if (best && best.status === "ready") {
        setResume(best.resume)
        setVersionId(best.version.id)
      }
    },
  }
  const actions = useTriageActions(store, view)
  return {
    store,
    view,
    actions: { ...actions, markOpenUnseen: () => undefined },
    resume,
    version,
    viewResumeId,
    scoreResumes,
    selectResume,
    selectVersion: (next) => setVersionId(next.id),
    selectView,
    countForResume: (id) =>
      folderCount(
        allEntries.filter((entry) => inResumeView(entry, id)),
        { kind: "all" }
      ).total,
  }
}
