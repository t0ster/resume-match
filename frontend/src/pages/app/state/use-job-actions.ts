import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { toast } from "sonner"
import type {
  Label,
  SetJobLabelInput,
  SetJobStageInput,
} from "@repo/backend/job-list/schema"
import {
  deleteJobs,
  emptyTrash,
  setJobArchived,
  setJobTrashed,
  setJobLabel,
  setJobSeen,
  setJobStage,
  setJobStarred,
  setAppliedResumeVersion,
} from "#pages/app/api/job-actions.functions.ts"
import type { getJobDetail } from "#pages/app/api/app.functions.ts"
import type { InfiniteData } from "@tanstack/react-query"
import {
  jobActionMutationKey,
  jobListQueryKey,
  jobQueryKey,
} from "../api/app.queries"
import type { JobListItem } from "../model/types"
import type { JobListPage } from "./use-job-list"

type ActionFields = Pick<
  JobListItem,
  | "stage"
  | "applied"
  | "appliedResumeVersionId"
  | "seen"
  | "starred"
  | "archived"
  | "trashed"
  | "labelIds"
>
type JobActionInput = { readonly jobIds: readonly string[] }
/** A backend input without the user, kept per union member. */
type WithoutUser<T> = T extends unknown ? Omit<T, "userId"> : never
type StageInput = WithoutUser<SetJobStageInput>
type QueryClient = ReturnType<typeof useQueryClient>
type JobRead = Awaited<ReturnType<typeof getJobDetail>>

/** Stops list and open-job reads so they cannot overwrite optimistic state. */
const cancelReads = (client: QueryClient) =>
  Promise.all([
    client.cancelQueries({ queryKey: jobListQueryKey }),
    client.cancelQueries({ queryKey: jobQueryKey }),
  ])

/** Rewrites each cached copy of job rows: every loaded list page and every open-job read. */
export function patchCachedRows(
  client: QueryClient,
  patch: (item: JobListItem) => JobListItem
) {
  client.setQueriesData<InfiniteData<JobListPage>>(
    { queryKey: jobListQueryKey },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map(patch),
        })),
      }
  )
  client.setQueriesData<JobRead>(
    { queryKey: jobQueryKey },
    (read) => read && { ...read, item: patch(read.item) }
  )
}

/** Every cached copy of job rows, from list pages and open-job reads. */
function cachedRows(client: QueryClient): JobListItem[] {
  return [
    ...client
      .getQueriesData<InfiniteData<JobListPage>>({ queryKey: jobListQueryKey })
      .flatMap(([, data]) => data?.pages.flatMap((page) => page.items) ?? []),
    ...client
      .getQueriesData<JobRead>({ queryKey: jobQueryKey })
      .flatMap(([, read]) => (read ? [read.item] : [])),
  ]
}

/** Reads every job list again (fresh counts) and the targets' open-job reads. */
const invalidateReads = (
  client: QueryClient,
  jobIds: readonly string[] | undefined
) =>
  Promise.all([
    client.invalidateQueries({ queryKey: jobListQueryKey }),
    ...(jobIds === undefined
      ? [client.invalidateQueries({ queryKey: jobQueryKey })]
      : jobIds.map((id) =>
          client.invalidateQueries({ queryKey: [...jobQueryKey, id] })
        )),
  ])

// One cache lifecycle for job setters; backend operations and responses remain separate.
function useJobListMutation<TInput extends JobActionInput, TOutput>(
  save: (input: TInput) => Promise<TOutput>,
  optimistic: (item: JobListItem, input: TInput) => Partial<ActionFields>,
  persisted: (
    output: TOutput
  ) => Array<{ id: JobListItem["id"] } & Partial<ActionFields>>
) {
  const client = useQueryClient()
  return useMutation({
    mutationKey: jobActionMutationKey,
    mutationFn: save,
    retry: false,
    onMutate: async (input) => {
      await cancelReads(client)
      const targets = new Set(input.jobIds)
      // Save only action fields: rollback must not erase newly polled match/classifier results.
      const previous = new Map<string, Partial<ActionFields>>()
      for (const item of cachedRows(client)) {
        if (!targets.has(item.id) || previous.has(item.id)) continue
        const patch = optimistic(item, input)
        previous.set(item.id, {
          ...("stage" in patch && { stage: item.stage }),
          ...("applied" in patch && { applied: item.applied }),
          ...("appliedResumeVersionId" in patch && {
            appliedResumeVersionId: item.appliedResumeVersionId,
          }),
          ...("seen" in patch && { seen: item.seen }),
          ...("starred" in patch && { starred: item.starred }),
          ...("archived" in patch && { archived: item.archived }),
          ...("trashed" in patch && { trashed: item.trashed }),
          ...("labelIds" in patch && { labelIds: item.labelIds }),
        })
      }
      patchCachedRows(client, (item) =>
        targets.has(item.id) ? { ...item, ...optimistic(item, input) } : item
      )
      return { previous }
    },
    onSuccess: async (output) => {
      await cancelReads(client)
      const saved = new Map(persisted(output).map((item) => [item.id, item]))
      patchCachedRows(client, (item) => ({ ...item, ...saved.get(item.id) }))
    },
    onError: async (_error, _input, context) => {
      await cancelReads(client)
      if (context)
        patchCachedRows(client, (item) => ({
          ...item,
          ...context.previous.get(item.id),
        }))
      reportUncertainSave(client)
    },
    onSettled: (_output, _error, input) =>
      invalidateReads(client, input.jobIds),
  })
}

function reportUncertainSave(client: QueryClient) {
  toast.error("Could not confirm job changes. Refresh to check saved state.", {
    duration: Infinity,
    action: {
      label: "Refresh",
      onClick: () => void invalidateReads(client, undefined),
    },
  })
}

/** Deletes jobs for good, removing the chosen rows from every cached list and open-job read at once. */
function useJobListRemoval<TInput>(
  remove: (input: TInput) => Promise<unknown>,
  removes: (item: JobListItem, input: TInput) => boolean
) {
  const client = useQueryClient()
  return useMutation({
    mutationKey: jobActionMutationKey,
    mutationFn: remove,
    retry: false,
    onMutate: async (input) => {
      await cancelReads(client)
      const lists = client
        .getQueriesData<InfiniteData<JobListPage>>({
          queryKey: jobListQueryKey,
        })
        .map(([queryKey, data]) => ({
          queryKey,
          removed:
            data?.pages.map((page) =>
              page.items.flatMap((item, index) =>
                removes(item, input) ? [{ item, index }] : []
              )
            ) ?? [],
        }))
      const jobs = client
        .getQueriesData<JobRead>({ queryKey: jobQueryKey })
        .filter(([, read]) => read && removes(read.item, input))
      client.setQueriesData<InfiniteData<JobListPage>>(
        { queryKey: jobListQueryKey },
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.filter((item) => !removes(item, input)),
            })),
          }
      )
      for (const [queryKey] of jobs) client.setQueryData(queryKey, null)
      return { lists, jobs }
    },
    onSuccess: (_output, _input, context) => {
      for (const [queryKey] of context.jobs) client.removeQueries({ queryKey })
    },
    onError: async (_error, _input, context) => {
      await cancelReads(client)
      for (const { queryKey, removed } of context?.lists ?? [])
        client.setQueryData<InfiniteData<JobListPage>>(
          queryKey,
          (data) =>
            data && {
              ...data,
              pages: data.pages.map((page, pageIndex) => {
                const restored = [...page.items]
                const ids = new Set(restored.map((item) => item.id))
                for (const { item, index } of removed[pageIndex] ?? []) {
                  if (ids.has(item.id)) continue
                  restored.splice(Math.min(index, restored.length), 0, item)
                  ids.add(item.id)
                }
                return { ...page, items: restored }
              }),
            }
        )
      for (const [queryKey, item] of context?.jobs ?? [])
        client.setQueryData(queryKey, item)
      reportUncertainSave(client)
    },
    onSettled: () => invalidateReads(client, undefined),
  })
}

/** UI commands over an explicit set of jobs; note editing is separate and single-job only. */
export interface JobActions {
  setLabel: (
    jobIds: JobListItem["id"][],
    labelId: Label["id"],
    present: boolean
  ) => Promise<void>
  /** Applied can record the resume version applied with; absent keeps each job's recorded one. */
  setStage: (
    jobIds: JobListItem["id"][],
    stage: JobListItem["stage"],
    appliedResumeVersionId?: NonNullable<JobListItem["appliedResumeVersionId"]>
  ) => void
  /** Records or clears the resume version one applied job was applied with. */
  setAppliedResumeVersion: (
    jobId: JobListItem["id"],
    appliedResumeVersionId: JobListItem["appliedResumeVersionId"]
  ) => void
  setSeen: (jobIds: JobListItem["id"][], seen: boolean) => void
  setStarred: (jobIds: JobListItem["id"][], starred: boolean) => void
  setArchived: (jobIds: JobListItem["id"][], archived: boolean) => void
  setTrashed: (jobIds: JobListItem["id"][], trashed: boolean) => void
  deleteForever: (jobIds: JobListItem["id"][]) => void
  emptyTrash: () => void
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
    (data: StageInput) => setJobStage({ data }),
    (item, input) => ({
      stage: input.stage,
      seen: item.stage === input.stage ? item.seen : true,
      archived: false,
      ...(input.stage === "applied" && {
        applied: true,
        appliedResumeVersionId:
          input.appliedResumeVersionId ?? item.appliedResumeVersionId,
      }),
    }),
    (output) =>
      output.map((item) => ({
        id: item.jobId,
        stage: item.stage,
        applied: item.stageAt.applied !== null,
        appliedResumeVersionId: item.appliedResumeVersionId,
        archived: item.archivedAt !== null,
        seen: item.seenAt !== null,
      }))
  )
  const appliedVersion = useJobListMutation(
    ({
      jobIds: [jobId],
      appliedResumeVersionId,
    }: {
      jobIds: readonly [JobListItem["id"]]
      appliedResumeVersionId: JobListItem["appliedResumeVersionId"]
    }) => setAppliedResumeVersion({ data: { jobId, appliedResumeVersionId } }),
    (_item, input) => ({
      appliedResumeVersionId: input.appliedResumeVersionId,
    }),
    (output) => [
      {
        id: output.jobId,
        appliedResumeVersionId: output.appliedResumeVersionId,
      },
    ]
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
  const archived = useJobListMutation(
    (data: Parameters<typeof setJobArchived>[0]["data"]) =>
      setJobArchived({ data }),
    (_item, input) => ({ archived: input.archived, seen: true }),
    (output) =>
      output.map((item) => ({
        id: item.jobId,
        archived: item.archivedAt !== null,
        seen: item.seenAt !== null,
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
  const deleted = useJobListRemoval(
    (data: Parameters<typeof deleteJobs>[0]["data"]) => deleteJobs({ data }),
    (item, input) => item.trashed && input.jobIds.includes(item.id)
  )
  const emptied = useJobListRemoval(
    () => emptyTrash(),
    (item) => item.trashed
  )
  const pending = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  return {
    pending,
    setLabel: async (jobIds, labelId, present) => {
      await label.mutateAsync({ jobIds, labelId, present })
    },
    setSeen: (jobIds, value) => seen.mutate({ jobIds, seen: value }),
    setStage: (jobIds, value, appliedResumeVersionId) =>
      stage.mutate(
        value === "applied"
          ? {
              jobIds,
              stage: value,
              ...(appliedResumeVersionId && { appliedResumeVersionId }),
            }
          : { jobIds, stage: value }
      ),
    setAppliedResumeVersion: (jobId, appliedResumeVersionId) =>
      appliedVersion.mutate({ jobIds: [jobId], appliedResumeVersionId }),
    setStarred: (jobIds, value) => starred.mutate({ jobIds, starred: value }),
    setArchived: (jobIds, value) =>
      archived.mutate({ jobIds, archived: value }),
    setTrashed: (jobIds, value) => trashed.mutate({ jobIds, trashed: value }),
    deleteForever: (jobIds) => deleted.mutate({ jobIds }),
    emptyTrash: () => emptied.mutate(undefined),
  }
}
