import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query"
import { createJobListPoll } from "#lib/match-discovery"
import {
  jobActionMutationKey,
  jobListQueryOptions,
  matchProcessingPollMs,
  resumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import type { JobListItem } from "../model/types"

/** A failed read, with a way to read again. */
export interface ReadFailure {
  message: string
  retry: () => void
}

/** The user's job list, or why it cannot be shown. */
export type JobListState =
  | { kind: "loading" }
  | ({ kind: "failed" } & ReadFailure)
  /** `refreshFailure` is set while the last read again failed; the items are from before it. */
  | {
      kind: "ready"
      items: Array<JobListItem>
      refreshFailure: ReadFailure | undefined
    }

/** Polls the job list while matches may still appear. */
const jobListPoll = createJobListPoll(matchProcessingPollMs)

/** Reads the user's job list, shared by every resume scope. */
export function useJobList(): JobListState {
  const client = useQueryClient()
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  const resumes = useQuery(resumesQueryOptions).data
  const query = useQuery({
    ...jobListQueryOptions,
    refetchInterval: (read) =>
      jobListPoll(
        read.state.data?.map((item) => ({
          jobId: item.id,
          matches: item.matches.map(({ resumeId, match }) => ({
            resumeId,
            status: match.kind,
          })),
          processing: item.matches.some(
            ({ match }) => match.kind === "matching"
          ),
        })),
        resumes
      ),
    // Polls, focus refreshes and detail invalidations must not replace optimistic state.
    // The final mutation invalidates this read; enabling again fetches persisted state.
    enabled: !writing,
  })

  const failure: ReadFailure | undefined = query.isError
    ? {
        message: query.error.message,
        retry: () => {
          if (client.isMutating({ mutationKey: jobActionMutationKey }) === 0)
            void query.refetch()
        },
      }
    : undefined
  if (query.data)
    return { kind: "ready", items: query.data, refreshFailure: failure }
  if (failure) return { kind: "failed", ...failure }
  return { kind: "loading" }
}
