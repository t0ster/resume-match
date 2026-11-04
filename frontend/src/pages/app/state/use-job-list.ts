import { useState } from "react"
import {
  keepPreviousData,
  useInfiniteQuery,
  useIsMutating,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import type { InfiniteData } from "@tanstack/react-query"
import {
  createJobListPoll,
  discoveryProgress,
  missingMatchClassifiers,
  useRestartOnFocus,
} from "#lib/match-discovery"
import {
  jobActionMutationKey,
  jobListQueryOptions,
  matchProcessingPollMs,
  resumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import type { JobListParams } from "#pages/app/api/app.queries.ts"
import type { JobListCounts, JobListItem } from "../model/types"

/** A failed read, with a way to read again. */
export interface ReadFailure {
  message: string
  retry: () => void
}

/** One read page of a job list. */
export type JobListPage = {
  items: JobListItem[]
  next: string | null
  total: number | null
  counts: JobListCounts | null
}

/** Pages read beyond this stop polling: every poll reads every loaded page again. */
const maxPolledPages = 4

/** A job list's loaded rows, deduplicated: a job can shift pages between reads. */
export function loadedRows(
  data: InfiniteData<JobListPage> | undefined
): JobListItem[] {
  const seen = new Set<string>()
  return (data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)))
}

/** A job list, or why it cannot be shown. */
export type JobListState =
  | { kind: "loading" }
  | ({ kind: "failed" } & ReadFailure)
  /** `refreshFailure` is set while the last read again failed; the rows are from before it. */
  | {
      kind: "ready"
      rows: JobListItem[]
      /** Jobs in the folder, scope and query, from the first page. */
      total: number
      counts: JobListCounts
      refreshFailure: ReadFailure | undefined
      hasNextPage: boolean
      loadingMore: boolean
      loadMoreFailure: ReadFailure | undefined
      /** Reads the next page; resolves to the rows loaded after it, or undefined when not read. */
      loadMore: () => Promise<JobListItem[] | undefined>
      /** Set while polling is paused because many pages are loaded: reads page one again. */
      refresh: (() => void) | undefined
      /** Whether the list polls for matches that may still appear. */
      discovering: boolean
      /** Changes whenever the list's matching progress changes. */
      fingerprint: string
    }

/**
 * Reads a job list's pages; polls the first page's counts while matches may still appear. Reads
 * never run while job writes are pending.
 */
export function useJobList(params: JobListParams): JobListState {
  const client = useQueryClient()
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  const resumes = useQuery(resumesQueryOptions).data
  const [poll] = useState(() => createJobListPoll(matchProcessingPollMs))
  const options = jobListQueryOptions(params)
  const key = JSON.stringify(options.queryKey)
  const progressOf = (data: InfiniteData<JobListPage> | undefined) => {
    const counts = data?.pages[0]?.counts ?? undefined
    const unclassified = loadedRows(data)
      .flatMap((item) => item.matches)
      .reduce(
        (sum, { match, classifiers }) =>
          sum +
          (match.kind === "matched" ? missingMatchClassifiers(classifiers) : 0),
        0
      )
    return discoveryProgress(
      counts && { ...counts, resumeTotals: [...counts.resumes.values()] },
      resumes,
      key,
      unclassified
    )
  }
  const intervalOf = (data: InfiniteData<JobListPage> | undefined) =>
    !data || data.pages.length > maxPolledPages ? false : poll(progressOf(data))
  const query = useInfiniteQuery({
    ...options,
    // Typing a search keeps the previous rows until the new ones arrive.
    placeholderData: (previous, previousQuery) => {
      const last = previousQuery?.queryKey.at(-1)
      const current = options.queryKey.at(-1)
      return typeof last === "object" &&
        typeof current === "object" &&
        last.folder === current.folder &&
        last.sort === current.sort &&
        last.resumeId === current.resumeId
        ? keepPreviousData(previous)
        : undefined
    },
    refetchInterval: (read) => intervalOf(read.state.data),
    // Polls, focus refreshes and detail invalidations must not replace optimistic state.
    // The final mutation invalidates this read; enabling again fetches persisted state.
    enabled: !writing,
  })
  /** Synchronous: catches reads requested before React rerenders with `writing`. */
  const canRead = () =>
    client.isMutating({ mutationKey: jobActionMutationKey }) === 0

  useRestartOnFocus(() => {
    poll.reset()
    if (canRead()) void client.invalidateQueries({ queryKey: options.queryKey })
  })

  const failure: ReadFailure | undefined =
    query.isError && !query.isFetchNextPageError
      ? {
          message: query.error.message,
          retry: () => {
            if (canRead()) void query.refetch()
          },
        }
      : undefined
  const first = query.data?.pages[0]
  if (query.data && first?.counts && first.total !== null)
    return {
      kind: "ready",
      rows: loadedRows(query.data),
      total: first.total,
      counts: first.counts,
      refreshFailure: failure,
      hasNextPage: query.hasNextPage,
      loadingMore: query.isFetchingNextPage,
      loadMoreFailure: query.isFetchNextPageError
        ? {
            message: query.error.message,
            retry: () => {
              if (canRead()) void query.fetchNextPage()
            },
          }
        : undefined,
      loadMore: async () => {
        if (!canRead() || !query.hasNextPage || query.isFetchingNextPage)
          return undefined
        const result = await query.fetchNextPage()
        return result.isSuccess ? loadedRows(result.data) : undefined
      },
      refresh:
        query.data.pages.length > maxPolledPages
          ? () => {
              if (!canRead()) return
              poll.reset()
              void client.resetQueries({ queryKey: options.queryKey })
            }
          : undefined,
      discovering: intervalOf(query.data) !== false,
      fingerprint: progressOf(query.data)?.fingerprint ?? "",
    }
  if (failure) return { kind: "failed", ...failure }
  return { kind: "loading" }
}
