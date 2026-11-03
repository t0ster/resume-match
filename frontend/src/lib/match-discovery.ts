/** How long a job list keeps polling for matches that may still appear while nothing changes. */
const discoveryWindowMs = 60_000

/** One job list entry as discovery sees it. */
export interface DiscoveryEntry {
  jobId: string
  /** Its matches: each resume with one, and that match's status. */
  matches: ReadonlyArray<{ resumeId: string; status: string }>
  /** Whether any of those matches is processing. */
  processing: boolean
}

/**
 * A job list's poll interval function, with its own idle window: how often to read the list again,
 * or false. Polls while any match or resume is processing; and, for at most `discoveryWindowMs`
 * without a change in match or resume progress, while a listed job lacks a match for a ready
 * resume. Matching starts asynchronously after imports and resume uploads, so pairs without a
 * match are pending until it does.
 */
export function createJobListPoll(pollMs: number) {
  // Progress is compared by value: each read decodes fresh objects.
  let progress = ""
  let unchangedSince = 0
  return (
    entries: ReadonlyArray<DiscoveryEntry> | undefined,
    resumes: ReadonlyArray<{ id: string; status: string }> | undefined,
    now = Date.now()
  ): number | false => {
    if (!entries) return false
    // Processing matches and resumes always end, so they poll until they do.
    if (
      entries.some((entry) => entry.processing) ||
      resumes?.some((resume) => resume.status === "processing")
    )
      return pollMs
    const ready = resumes?.filter((resume) => resume.status === "ready") ?? []
    const pending = entries.some((entry) =>
      ready.some(
        (resume) => !entry.matches.some((match) => match.resumeId === resume.id)
      )
    )
    if (!pending) return false
    const current = [
      ...entries.map((entry) => entry.jobId),
      ...entries.flatMap((entry) =>
        entry.matches.map((m) => `${entry.jobId}|${m.resumeId}|${m.status}`)
      ),
      ...(resumes ?? []).map((resume) => `${resume.id}|${resume.status}`),
    ]
      .sort()
      .join()
    if (current !== progress) {
      progress = current
      unchangedSince = now
    }
    return now - unchangedSince < discoveryWindowMs ? pollMs : false
  }
}
