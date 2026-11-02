import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { toast } from "sonner"
import type { Label, SetJobLabelInput } from "@repo/backend/handjob/schema"
import {
  setJobTrashed,
  setJobLabel,
  setJobSeen,
  setJobStage,
  setJobStarred,
} from "#pages/app/api/job-actions.functions.ts"
import { jobActionMutationKey, jobListQueryOptions } from "../api/app.queries"
import type { JobListItem } from "../model/types"

type ActionFields = Pick<
  JobListItem,
  "stage" | "seen" | "starred" | "trashed" | "labelIds"
>
type JobActionInput = { readonly jobIds: readonly string[] }

// One cache lifecycle for job setters; backend operations and responses remain separate.
function useJobListMutation<TInput extends JobActionInput, TOutput>(
  save: (input: TInput) => Promise<TOutput>,
  optimistic: (item: JobListItem, input: TInput) => Partial<ActionFields>,
  persisted: (
    output: TOutput
  ) => Array<{ id: JobListItem["id"] } & Partial<ActionFields>>
) {
  const client = useQueryClient()
  const queryKey = jobListQueryOptions.queryKey
  return useMutation({
    mutationKey: jobActionMutationKey,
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
          .map((item) => {
            const patch = optimistic(item, input)
            return [
              item.id,
              {
                ...("stage" in patch && { stage: item.stage }),
                ...("seen" in patch && { seen: item.seen }),
                ...("starred" in patch && { starred: item.starred }),
                ...("trashed" in patch && { trashed: item.trashed }),
                ...("labelIds" in patch && { labelIds: item.labelIds }),
              },
            ] as const
          })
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
  setLabel: (
    jobIds: JobListItem["id"][],
    labelId: Label["id"],
    present: boolean
  ) => Promise<void>
  setStage: (jobIds: JobListItem["id"][], stage: JobListItem["stage"]) => void
  setSeen: (jobIds: JobListItem["id"][], seen: boolean) => void
  setStarred: (jobIds: JobListItem["id"][], starred: boolean) => void
  setTrashed: (jobIds: JobListItem["id"][], trashed: boolean) => void
  pending: boolean
}

/** Optimistic job setters; controls prevent overlapping user writes while opening can mark a new job seen. */
export function useJobActions(): JobActions {
  const label = useJobListMutation(
    (data: Omit<SetJobLabelInput, "userId">) => setJobLabel({ data }),
    (item, input) => ({
      labelIds: input.present
        ? [...new Set([...item.labelIds, input.labelId])]
        : item.labelIds.filter((id) => id !== input.labelId),
    }),
    (output) =>
      output.map((item) => ({ id: item.jobId, labelIds: item.labelIds }))
  )
  const seen = useJobListMutation(
    (data: Parameters<typeof setJobSeen>[0]["data"]) => setJobSeen({ data }),
    (_item, input) => ({ seen: input.seen }),
    (output) =>
      output.map((item) => ({ id: item.jobId, seen: item.seenAt !== null }))
  )
  const stage = useJobListMutation(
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
    (data: Parameters<typeof setJobStarred>[0]["data"]) =>
      setJobStarred({ data }),
    (_item, input) => ({ starred: input.starred }),
    (output) =>
      output.map((item) => ({
        id: item.jobId,
        starred: item.starredAt !== null,
      }))
  )
  const trashed = useJobListMutation(
    (data: Parameters<typeof setJobTrashed>[0]["data"]) =>
      setJobTrashed({ data }),
    (_item, input) => ({ trashed: input.trashed, seen: true }),
    (output) =>
      output.map((item) => ({
        id: item.jobId,
        trashed: item.trashedAt !== null,
        seen: item.seenAt !== null,
      }))
  )
  const pending = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  return {
    pending,
    setLabel: async (jobIds, labelId, present) => {
      await label.mutateAsync({ jobIds, labelId, present })
    },
    setSeen: (jobIds, value) => seen.mutate({ jobIds, seen: value }),
    setStage: (jobIds, value) => stage.mutate({ jobIds, stage: value }),
    setStarred: (jobIds, value) => starred.mutate({ jobIds, starred: value }),
    setTrashed: (jobIds, value) => trashed.mutate({ jobIds, trashed: value }),
  }
}
