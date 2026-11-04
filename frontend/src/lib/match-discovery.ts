import { useEffect, useRef } from "react"
import { Struct } from "effect"
import { jobListMatchSchema } from "@repo/backend/job-search/schema"
import type { JobListMatch } from "@repo/backend/job-search/schema"

const matchClassifierIds = Struct.keys(
  jobListMatchSchema.fields.classifiers.fields
)

/** Match classifier results a ready match still lacks: they compute after assessments. */
export const missingMatchClassifiers = (
  classifiers: JobListMatch["classifiers"]
) => matchClassifierIds.filter((id) => classifiers[id] === undefined).length

/** How long a job list keeps polling for matches that may still appear while nothing changes. */
const discoveryWindowMs = 60_000

/** A job list's matching progress, from its first page's counts and the resume listing. */
export interface DiscoveryProgress {
  /** Processing matches, or any resume is processing. */
  processing: boolean
  /** Listed jobs lacking a match for a ready resume in scope, or loaded ready matches lacking classifier results. */
  pending: boolean
  /** Changes whenever matching progresses: counts, resume statuses, the list's own key. */
  fingerprint: string
}

/**
 * A job list's poll interval function, with its own idle window: how often to read the list again,
 * or false. Polls while anything is processing; and, for at most `discoveryWindowMs` without a
 * fingerprint change, while matches are pending. Matching starts asynchronously after imports and
 * resume uploads, so pairs without a match are pending until it does.
 */
export function createJobListPoll(pollMs: number) {
  let fingerprint = ""
  let unchangedSince = 0
  const poll = (
    progress: DiscoveryProgress | undefined,
    now = Date.now()
  ): number | false => {
    if (!progress) return false
    // Processing matches and resumes always end, so they poll until they do.
    if (progress.processing) return pollMs
    if (!progress.pending) return false
    if (progress.fingerprint !== fingerprint) {
      fingerprint = progress.fingerprint
      unchangedSince = now
    }
    return now - unchangedSince < discoveryWindowMs ? pollMs : false
  }
  return Object.assign(poll, {
    /** Starts a new idle window; the caller reads the list again so its interval is re-evaluated. */
    reset: () => {
      fingerprint = ""
    },
  })
}

/**
 * Calls `restart` whenever the window gains focus: it resets a poll's idle window and reads the
 * list again, which re-evaluates a stopped interval.
 */
export function useRestartOnFocus(restart: () => void) {
  const latest = useRef(restart)
  latest.current = restart
  useEffect(() => {
    const onFocus = () => latest.current()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [])
}

/** Progress of a job list's first-page counts and the resume listing; undefined before counts. */
export function discoveryProgress(
  counts:
    | {
        processing: number
        pending: number
        all: number
        /** Jobs with each resume's match. */
        resumeTotals: ReadonlyArray<number>
      }
    | undefined,
  resumes: ReadonlyArray<{ id: string; status: string }> | undefined,
  key: string,
  /** Match classifier results loaded ready matches lack, counted per result; failed classifiers never fill them. */
  unclassified: number
): DiscoveryProgress | undefined {
  if (!counts) return undefined
  return {
    processing:
      counts.processing > 0 ||
      Boolean(resumes?.some((resume) => resume.status === "processing")),
    pending: counts.pending > 0 || unclassified > 0,
    fingerprint: [
      key,
      counts.processing,
      counts.pending,
      counts.all,
      unclassified,
      ...counts.resumeTotals,
      ...(resumes ?? []).map((resume) => `${resume.id}|${resume.status}`),
    ].join(),
  }
}
