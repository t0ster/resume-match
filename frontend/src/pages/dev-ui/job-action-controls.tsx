import { Schema } from "effect"
import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { stageSchema } from "@repo/backend/job-list/schema"
import type { Stage } from "@repo/backend/job-list/schema"
import { Button } from "#components/ui/button"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import {
  setJobSeen,
  setJobStage,
  setJobStarred,
  setJobTrashed,
} from "#pages/app/api/job-actions.functions.ts"
import {
  jobActionMutationKey,
  jobEntriesQueryOptions,
} from "#pages/dev-ui/api/jobs.queries.ts"

const stageItems = [
  { value: "inbox", label: "Inbox" },
  ...stageSchema.literals.map((stage) => ({
    value: stage,
    label: stage.charAt(0).toUpperCase() + stage.slice(1),
  })),
]

/** Confirm writes before refreshing the job list; no optimistic saved state. */
function useJobActionMutation<T>(save: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: jobActionMutationKey,
    mutationFn: save,
    retry: false,
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: jobEntriesQueryOptions().queryKey,
      }),
  })
}

/** Explicit setters for one job or a checked group; notes remain a separate single-job control. */
export function JobActionControls({
  jobIds,
}: {
  jobIds: Array<string>
}): React.JSX.Element {
  const seen = useJobActionMutation((value: boolean) =>
    setJobSeen({ data: { jobIds, seen: value } })
  )
  const stage = useJobActionMutation((value: Stage | null) =>
    setJobStage({ data: { jobIds, stage: value } })
  )
  const starred = useJobActionMutation((value: boolean) =>
    setJobStarred({ data: { jobIds, starred: value } })
  )
  const trashed = useJobActionMutation((value: boolean) =>
    setJobTrashed({ data: { jobIds, trashed: value } })
  )
  const mutations = [seen, stage, starred, trashed]
  const pending = mutations.some((mutation) => mutation.isPending)
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  const error = mutations.find((mutation) => mutation.error)?.error
  const disabled = writing || jobIds.length === 0 || jobIds.length > 500
  const run = (action: () => void) => {
    for (const mutation of mutations) mutation.reset()
    action()
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => seen.mutate(true))}
        >
          Mark seen
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => seen.mutate(false))}
        >
          Mark unseen
        </Button>
        <Select<string>
          items={stageItems}
          value={null}
          disabled={disabled}
          onValueChange={(value) => {
            if (value === "inbox") run(() => stage.mutate(null))
            else {
              if (Schema.is(stageSchema)(value)) run(() => stage.mutate(value))
            }
          }}
        >
          <SelectTrigger
            size="sm"
            aria-label="Set job stage"
            className="min-w-36"
          >
            <SelectValue placeholder="Set stage…" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {stageItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => starred.mutate(true))}
        >
          Star
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => starred.mutate(false))}
        >
          Unstar
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => trashed.mutate(true))}
        >
          Move to trash
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => trashed.mutate(false))}
        >
          Restore
        </Button>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {pending
          ? "Saving…"
          : mutations.some((mutation) => mutation.isSuccess)
            ? "Saved"
            : ""}
      </p>
      {jobIds.length > 500 && (
        <p role="alert">Select at most 500 jobs per action.</p>
      )}
      {error && (
        <p role="alert" className="text-red-700 dark:text-red-300">
          Not saved: {error.message}
        </p>
      )}
    </div>
  )
}
