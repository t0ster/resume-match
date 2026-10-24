import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { toast } from "sonner"
import type { SetJobSeenInput } from "@repo/backend/api/client"
import {
  setJobHidden,
  setJobSeen,
  setJobStage,
  setJobStarred,
} from "#lib/job-actions.functions"
import { jobActionMutationKey, jobListQueryOptions } from "../api/app.queries"
import type { JobListItem } from "../model/types"

type ActionFields = Pick<JobListItem, "stage" | "seen" | "starred" | "hidden">
type JobActionInput = Pick<SetJobSeenInput, "resumeId" | "jobIds">

// One cache lifecycle for the four setters; backend operations and responses remain separate.
function useJobListMutation<TInput extends JobActionInput, TOutput>(
  resumeId: string,
  save: (input: TInput) => Promise<TOutput>,
  optimistic: (item: JobListItem, input: TInput) => Partial<ActionFields>,
  persisted: (output: TOutput) => Array<{ id: string } & Partial<ActionFields>>
) {
  const client = useQueryClient()
  const queryKey = jobListQueryOptions(resumeId).queryKey
  return useMutation({
    mutationKey: jobActionMutationKey(resumeId),
    mutationFn: save,
    retry: false,
    onMutate: async (input) => {
      await client.cancelQueries({ queryKey })
      const targets = new Set(input.jobIds)
      // Save only action fields: rollback must not erase newly polled match/classifier results.
      const previous = new Map(
        client
          .getQueryData(queryKey)
          ?.filter((item) => targets.has(item.id))
          .map((item) => [
            item.id,
            {
              stage: item.stage,
              seen: item.seen,
              starred: item.starred,
              hidden: item.hidden,
            },
          ])
      )
      client.setQueryData(queryKey, (items) =>
        items?.map((item) =>
          targets.has(item.id) ? { ...item, ...optimistic(item, input) } : item
        )
      )
      return { previous }
    },
    onSuccess: async (output) => {
      await client.cancelQueries({ queryKey })
      const saved = new Map(persisted(output).map((item) => [item.id, item]))
      client.setQueryData(queryKey, (items) =>
        items?.map((item) => ({ ...item, ...saved.get(item.id) }))
      )
    },
    onError: async (_error, _input, context) => {
      await client.cancelQueries({ queryKey })
      if (context)
        client.setQueryData(queryKey, (items) =>
          items?.map((item) => ({ ...item, ...context.previous.get(item.id) }))
        )
      toast.error(
        "Could not confirm job changes. Refresh to check saved state.",
        {
          duration: Infinity,
          action: {
            label: "Refresh",
            onClick: () => void client.invalidateQueries({ queryKey }),
          },
        }
      )
    },
    onSettled: () => client.invalidateQueries({ queryKey }),
  })
}

/** UI commands over an explicit set of jobs; note editing is separate and single-job only. */
export interface JobActions {
  setStage: (jobIds: string[], stage: JobListItem["stage"]) => void
  setSeen: (jobIds: string[], seen: boolean) => void
  setStarred: (jobIds: string[], starred: boolean) => void
  setHidden: (jobIds: string[], hidden: boolean) => void
  pending: boolean
}

/** Optimistic job setters; controls prevent overlapping user writes while opening can mark a new job seen. */
export function useJobActions(resumeId: string): JobActions {
  const seen = useJobListMutation(
    resumeId,
    (data: Parameters<typeof setJobSeen>[0]["data"]) => setJobSeen({ data }),
    (_item, input) => ({ seen: input.seen }),
    (output) =>
      output.map((item) => ({ id: item.jobId, seen: item.seenAt !== null }))
  )
  const stage = useJobListMutation(
    resumeId,
    (data: Parameters<typeof setJobStage>[0]["data"]) => setJobStage({ data }),
    (item, input) => ({
      stage: input.stage,
      seen: item.stage === input.stage ? item.seen : true,
    }),
    (output) =>
      output.map((item) => ({
        id: item.jobId,
        stage: item.stage,
        seen: item.seenAt !== null,
      }))
  )
  const starred = useJobListMutation(
    resumeId,
    (data: Parameters<typeof setJobStarred>[0]["data"]) =>
      setJobStarred({ data }),
    (_item, input) => ({ starred: input.starred }),
    (output) =>
      output.map((item) => ({
        id: item.jobId,
        starred: item.starredAt !== null,
      }))
  )
  const hidden = useJobListMutation(
    resumeId,
    (data: Parameters<typeof setJobHidden>[0]["data"]) =>
      setJobHidden({ data }),
    (_item, input) => ({ hidden: input.hidden, seen: true }),
    (output) =>
      output.map((item) => ({
        id: item.jobId,
        hidden: item.hiddenAt !== null,
        seen: item.seenAt !== null,
      }))
  )
  const pending =
    useIsMutating({ mutationKey: jobActionMutationKey(resumeId) }) > 0
  return {
    pending,
    setSeen: (jobIds, value) => seen.mutate({ resumeId, jobIds, seen: value }),
    setStage: (jobIds, value) =>
      stage.mutate({ resumeId, jobIds, stage: value }),
    setStarred: (jobIds, value) =>
      starred.mutate({ resumeId, jobIds, starred: value }),
    setHidden: (jobIds, value) =>
      hidden.mutate({ resumeId, jobIds, hidden: value }),
  }
}
